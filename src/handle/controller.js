// Turns readings from a real handle into the simulator's own actions. A real wheel has a position and keeps moving when the simulator refuses it, so every control
// with a position must "engage": it drives the simulator only while the two agree, and after a mismatch the user turns the real part back until they meet.
import { SENSOR, COUNTS } from './protocol.js';
import * as PH from '../physics.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), LOCK = PH.CONSTANTS.lockFraction;
export const DEFAULT_CAL = {
  wheel0: 0, wheelLock: 4 * COUNTS, wheelFull: 5 * COUNTS,  // counts at closed, at the lock click and fully open. Placeholders until the handle is calibrated
  slideOpen: 0, slideClosed: 600,                           // 0.1 mm
  microMmPerTurn: 2, microSign: 1, rollSign: 1, advSign: 1, advGain: 1,
};
const STALE = 0.3, MISMATCH = 0.06, REVERSE = 0.02, START = 0.004;
export class HandleController {
  constructor(sim, cal = {}) { this.sim = sim; this.cal = { ...DEFAULT_CAL, ...cal }; this.raw = null; this.age = 1e9; this.slip = 0; this.onMove = () => { }; this.clear(); }
  clear() { this.wheelOn = false; this.refusedFor = null; this.slideOn = false; this.p = null; this.dir = 1; this.last = null; this.acc = { roll: 0, adv: 0, micro: 0 }; this.pendingUnlock = 0; this.drove = {}; this.microIdle = 1; this.inferredUnlocks = this.inferredUnlocks || 0; }
  setCal(c) { Object.assign(this.cal, c); this.slip = 0; this.clear(); }
  has(name) { return !!(this.raw && this.raw.sensors & SENSOR[name]); }
  // piecewise, so the real click always lands on the simulator's 80%, whatever share of the turns it really takes
  fraction(counts) { const c = this.cal, t = (counts - c.wheel0) * Math.sign(c.wheelFull - c.wheel0 || 1) - this.slip, a = Math.abs(c.wheelLock - c.wheel0) || 1, b = Math.abs(c.wheelFull - c.wheelLock) || 1; return t <= a ? t / a * LOCK : LOCK + (t - a) / b * (1 - LOCK); }
  slideFrac(v) { const c = this.cal; return clamp((v - c.slideOpen) / ((c.slideClosed - c.slideOpen) || 1), 0, 1); }
  feed(s) {
    const was = this.raw; this.raw = s; this.age = 0;
    if (was && s.ms < was.ms) { this.clear(); return; }                      // the board restarted: its counts began again
    if (!was) return;
    if (s.sensors & SENSOR.lock && s.buttons & 1 && !(was.buttons & 1)) this.lockPressed();
    const T = s.sensors & was.sensors; let roll = 0;
    if (T & SENSOR.shaft) { this.acc.adv += (s.adv - was.adv) / 100 * this.cal.advSign * this.cal.advGain; }
    if (T & SENSOR.roll) roll = s.roll - was.roll; else if (T & SENSOR.shaft) roll = s.twist - was.twist;   // the base unit's roller feels only push and pull, so gravity is the better witness for turning
    this.acc.roll += roll / 100 * this.cal.rollSign;
    if (T & SENSOR.micro) this.acc.micro += (s.micro - was.micro) / COUNTS * this.cal.microSign;
  }
  lockPressed() { // the button only matters at the click, so a press there also corrects any slip of the roller on the wheel
    this.onMove(); const p = this.has('wheel') ? this.fraction(this.raw.wheel) : null;
    if (p != null && Math.abs(p - LOCK) < 0.05) { this.slip += (p - LOCK) / LOCK * Math.abs(this.cal.wheelLock - this.cal.wheel0); if (this.p != null) this.p = LOCK; this.pendingUnlock = 1; }
    else this.sim.act.unlock();
  }
  tick(dt) {
    const S = this.sim, I = S.input; for (const k in this.drove) if (this.drove[k]) { I[k] = 0; this.drove[k] = false; }
    this.age += dt; if (!this.raw || this.age > STALE) { if (this.raw) { this.raw = null; this.clear(); } return; }
    if (!S.started || S.finished) { this.acc.roll = this.acc.adv = this.acc.micro = 0; return; }
    if (S.fx) { this.acc.roll = this.acc.adv = this.acc.micro = 0; this.p = null; return; }
    if (this.has('wheel')) this.wheel(dt); if (this.has('slide')) this.slide(); if (this.has('micro')) this.micro(dt); this.shaft(dt);
  }
  drive(k, v) { this.sim.input[k] = v; this.drove[k] = true; }
  wheel(dt) {
    const S = this.sim, d = S.dev; let p = clamp(this.fraction(this.raw.wheel), 0, 1); if (p > 0.985) p = 1; if (p < 0.01) p = 0; const prev = this.p ?? p, dp = p - prev; this.p = p;
    if (Math.abs(dp) > 0.002) this.onMove();
    if (!this.wheelOn) { if (this.refusedFor > 0) this.refusedFor -= dt; if (!(this.refusedFor > 0) && Math.abs(p - d.f) <= START || (prev - d.f) * (p - d.f) < 0) { this.wheelOn = true; this.refusedFor = null; this.dir = 1; } else return; }
    if (this.pendingUnlock > 0) { this.pendingUnlock -= dt; if (d.locked) { this.pendingUnlock = 0; S.act.unlock(); return; } }
    if (d.locked && p > LOCK + 0.03) { this.inferredUnlocks++; S.act.unlock(); return; } // a real wheel cannot pass the click unless the button was pressed, so the button sensor missed it
    let to = p; if (d.lockArmed && !d.locked && d.f < LOCK && p > LOCK - 0.008 && p < LOCK + 0.03) to = LOCK + 0.001;
    const e = to - d.f; if (Math.abs(e) > MISMATCH) { this.wheelOn = false; return; }
    if (d.f >= 1 && p > 0.95) return; if (d.locked && e > 0) return;
    const dir = e > 0 ? 1 : -1, need = d.f <= 0 ? START : dir !== this.dir || d.f > LOCK && dir < 0 ? REVERSE : 0.0008; if (Math.abs(e) < need) return; // hand tremor must not count as a re-sheath
    this.dir = dir; const lim = Math.max(Math.abs(dp) * 1.3, 0.002); if (S.act.wheel(clamp(e, -lim, lim)) === false && !d.locked) { this.wheelOn = false; this.refusedFor = 1; }   // refused: one mistake, then wait until the wheel has been turned back
  }
  slide() {
    const S = this.sim, x = S.dev.macro, m = this.slideFrac(this.raw.slide), prev = this.m ?? m; this.m = m; if (Math.abs(m - prev) > 0.02) this.onMove();
    if (!this.slideOn) { if (Math.abs(m - x) <= 0.08) this.slideOn = true; else return; }
    if (x >= 1) { if (m < 0.9) this.slideOn = false; return; } if (m <= x + 0.1 && !(x > 0 && m > 0.95)) return;
    if (S.macroState() === 'ready') this.drive('macro', 1); else { this.slideOn = false; S.act.macroTry(); }
  }
  micro(dt) {
    const t = this.acc.micro, S = this.sim; if (Math.abs(t) < 0.02) { this.microIdle += dt; return; } this.acc.micro = 0; this.onMove();
    if (t > 0) { if (S.dev.gap > 0) S.act.microStep(t * this.cal.microMmPerTurn); else if (this.microIdle > 1 && S.phase >= 5) S.act.microStep(t); } this.microIdle = 0;
  }
  shaft(dt) {
    const S = this.sim, a = this.acc; if (Math.abs(a.roll) >= 0.5) { if (!(S.phase >= 5 && S.phase < 8 && S.dev.f > 0.1)) this.drive('rot', a.roll / (25 * dt)); if (Math.abs(a.roll) > 1.5) this.onMove(); a.roll = 0; }
    if (this.has('shaft') && Math.abs(a.adv) >= 0.1) { const root = S.phase >= 4 && S.phase <= 7 || (S.phase === 8 && S.dev.s > S.lm.ann - 60); this.drive('adv', a.adv / ((root ? 9 : 28) * dt)); S.input.fast = 0; a.adv = 0; this.onMove(); }
  }
  // one line for the screen, or '' when all is well
  advice() {
    const S = this.sim, d = S.dev; if (!this.raw) return 'No signal from the handle.'; if (!S.started || S.finished || S.fx) return '';
    if (this.has('wheel') && !this.wheelOn && this.p != null) return `Turn the real wheel ${this.p > d.f ? 'back' : 'on'} to ${Math.round(d.f * 100)}% to match the screen. It is at ${Math.round(this.p * 100)}%.`;
    if (this.has('slide') && !this.slideOn && d.macro < 1) return 'Push the macro slide forward again to match the screen.'; return '';
  }
}
