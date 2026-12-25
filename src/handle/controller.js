// Turns readings from a real handle into the simulator's own actions. A real wheel has a position and keeps moving when the simulator refuses it, so every control
// with a position must "engage": it drives the simulator only while the two agree, and after a mismatch the user turns the real part back until they meet.
import { SENSOR, COUNTS } from './protocol.js';
import * as PH from '../physics.js';
const clamp = (x, a, b) => Math.min(b, Math.max(a, x)), LOCK = PH.CONSTANTS.lockFraction;
export const DEFAULT_CAL = {
  wheel0: 0, wheelLock: 4 * COUNTS, wheelFull: 5 * COUNTS,  // counts at closed, at the lock click and fully open. Placeholders until the handle is calibrated
  slideOpen: 0, slideClosed: 800,                           // 0.1 mm
  microMmPerTurn: 2, microSign: 1, rollSign: -1, advSign: 1, advGain: 1,  // the simulator counts a turn of the system anticlockwise seen from behind
};
const STALE = 0.3, MISMATCH = 0.06, REVERSE = 0.02, START = 0.004, CLICK = 0.008, STOP = 0.04, STILL = 0.003, REST = 0.5, SURE = 0.01;
export class HandleController {
  constructor(sim, cal = {}) { this.sim = sim; this.cal = { ...DEFAULT_CAL, ...cal }; this.onMove = () => { }; this.inferredUnlocks = 0; this.forget(); }
  forget() { this.raw = null; this.age = 1e9; this.boot = this.seen = null; this.lost = false; this.offset = 0; this.clear(); }   // another handle, or none: nothing is known about where its wheel stands
  clear() { this.wheelOn = false; this.refusedFor = null; this.slideOn = false; this.p = null; this.dir = 1; this.rest = { p: null, at: -1, t: 0, side: 0 }; this.acc = { roll: 0, adv: 0, micro: 0 }; this.press = null; this.pendingUnlock = 0; this.drove = {}; this.microIdle = 1; }
  setCal(c) { const at = this.seen; Object.assign(this.cal, c); this.offset = 0; this.clear(); if (this.has('wheel') && this.raw.boot !== this.cal.boot) this.reads(clamp(at ?? 0, 0, 1)); }
  has(name) { return !!(this.raw && this.raw.sensors & SENSOR[name]); }
  // piecewise, so the real click always lands on the simulator's 80%, whatever share of the turns it really takes
  spans() { const c = this.cal; return [Math.abs(c.wheelLock - c.wheel0) || 1, Math.abs(c.wheelFull - c.wheelLock) || 1]; }
  along(counts) { const c = this.cal; return (counts - c.wheel0) * Math.sign(c.wheelFull - c.wheel0 || 1); }
  fraction(counts) { const [a, b] = this.spans(), t = this.along(counts) - this.offset; return t <= a ? t / a * LOCK : LOCK + (t - a) / b * (1 - LOCK); }
  reads(p) { if (this.raw.fixed) return; const [a, b] = this.spans(); this.offset = this.along(this.raw.wheel) - (p <= LOCK ? p / LOCK * a : a + (p - LOCK) / (1 - LOCK) * b); this.seen = p; if (this.p !== null) this.p = p; }   // from now on the wheel, where it stands, counts as this fraction. A camera reads the marker itself, so there is nothing to put right
  where() { const p = this.fraction(this.raw.wheel); return p > 0.985 ? 1 : p < 0.01 ? 0 : p; }
  pushed(adv) { return adv / 100 * this.cal.advSign * this.cal.advGain; }   // mm of the catheter, in is plus
  slideFrac(v) { const c = this.cal; return clamp((v - c.slideOpen) / ((c.slideClosed - c.slideOpen) || 1), 0, 1); }
  feed(s) {
    const was = this.raw; this.raw = s; this.age = 0;
    if (s.boot !== this.boot) { this.boot = s.boot; this.lost = true; this.clear(); }
    if (this.lost && this.has('wheel')) { // the board was switched on again, so its counts began again at 0. In a case the wheel is taken to stand where it was, otherwise all the way back
      this.lost = false; if (s.fixed || s.boot === this.cal.boot) this.offset = 0; else this.reads(this.sim.started && !this.sim.finished ? clamp(this.seen ?? 0, 0, 1) : 0);
    }
    if (this.has('wheel')) { this.seen = this.fraction(s.wheel); if (this.seen < 0) this.reads(0); }   // the real wheel cannot go back past closed, so it was not as far on as it seemed
    if (!was || was.boot !== s.boot) return;
    if (s.sensors & SENSOR.lock && s.buttons & 1 && !(was.buttons & 1)) { this.press = { p: this.has('wheel') ? this.seen : null }; this.onMove(); }
    const T = s.sensors & was.sensors; let roll = 0;
    if (T & SENSOR.shaft) this.acc.adv += this.pushed(s.adv - was.adv);
    if (T & SENSOR.roll) roll = s.roll - was.roll; else if (T & SENSOR.shaft) roll = s.twist - was.twist;   // the base unit's roller feels only push and pull, so gravity is the better witness for turning
    this.acc.roll += roll / 100 * this.cal.rollSign;
    if (T & SENSOR.micro) this.acc.micro += (s.micro - was.micro) / COUNTS * this.cal.microSign;
  }
  pressed() { // away from the click the real button does nothing. At the click the wheel stands at a stop, so a press there also shows how far the roller has slipped
    const S = this.sim, d = S.dev, p = this.press.p, click = p !== null && Math.abs(p - LOCK) < STOP; this.press = null;
    if (click && (d.locked || d.lockArmed)) { if (d.locked) this.pendingUnlock = 1; this.reads(LOCK); }   // pressed before the screen had locked: it locks now, and the check at 80% still comes first
    else if (p === null || !d.locked) S.act.unlock();   // no wheel sensor, or nothing to unlock: then the simulator only says so
  }
  watch() { this.acc.roll = this.acc.adv = this.acc.micro = 0; this.press = null; this.pendingUnlock = 0; if (this.has('wheel')) this.p = this.where(); }   // the case stands still: see where the handle is, and let nothing that is done to it count
  idle(dt) { this.age += dt; this.watch(); }
  tick(dt) {
    const S = this.sim, I = S.input; for (const k in this.drove) if (this.drove[k]) { I[k] = 0; this.drove[k] = false; }
    this.age += dt; if (!this.raw || this.age > STALE) { if (this.raw) { this.raw = null; this.clear(); } return; }
    if (!S.started || S.finished) { this.watch(); return; }
    if (S.fx) { const told = this.press; this.watch(); if (told) S.act.unlock(); return; }   // it says to wait
    if (this.press) this.pressed();
    if (this.has('wheel')) this.wheel(dt); if (this.has('slide')) this.slide(); if (this.has('micro')) this.micro(dt); this.shaft(dt);
  }
  drive(k, v) { this.sim.input[k] = v; this.drove[k] = true; }
  // The roller slips a little on the wheel, but the real wheel has stops. A wheel that rests just short of one is there and can go no further, so the reading is put
  // right. Once each way for every visit to a stop: otherwise a slow turn away from it, with pauses, would never show
  stops(dt) {
    if (this.raw.fixed) return; const d = this.sim.dev, p = this.seen, R = this.rest; R.p = R.p === null ? p : R.p + (p - R.p) * Math.min(1, dt * 6); if (Math.abs(R.p - R.at) > STILL) { R.at = R.p; R.t = 0; }
    const stop = Math.abs(p - LOCK) < STOP ? LOCK : p < STOP ? 0 : null; if (stop === null) { R.side = 0; return; }
    const side = p < stop + CLICK ? 1 : -1; R.t += dt; if (R.t < REST || side === R.side) return;
    if (stop ? d.locked || d.lockArmed && this.wheelOn && this.dir > 0 : this.wheelOn && this.dir < 0) { this.reads(stop + p - R.p); R.p = R.at = stop; R.side = side; }   // by the smoothed reading, not by one shaky sample
  }
  wheel(dt) {
    const S = this.sim, d = S.dev; this.stops(dt); const p = this.where(), prev = this.p ?? p, dp = p - prev; this.p = p;
    if (Math.abs(dp) > 0.002) this.onMove();
    if (!this.wheelOn) { if (this.refusedFor > 0) this.refusedFor -= dt; if (!(this.refusedFor > 0) && Math.abs(p - d.f) <= (d.f > 0.02 ? 0.01 : START) || (prev - d.f) * (p - d.f) < 0) { this.wheelOn = true; this.refusedFor = null; this.dir = 1; } else return; }
    if (this.pendingUnlock > 0) { this.pendingUnlock -= dt; if (d.locked) { this.pendingUnlock = 0; S.act.unlock(); return; } }
    if (d.locked && p > LOCK) { // only the lock button releases the valve. Until it is pressed the wheel turns on and clicks, and the marker in the window stays: so a marker that moves on shows that it was
      if (this.raw.fixed) { if (p > LOCK + SURE) { this.inferredUnlocks++; S.act.unlock(); } } else if (p > LOCK + CLICK) { S.act.wheel(p - LOCK); this.reads(LOCK); this.p = LOCK; return; }
    }
    let to = p; if (d.lockArmed && !d.locked && d.f < LOCK && p > LOCK - CLICK && p < LOCK + STOP) to = LOCK + 0.001;
    const e = to - d.f; if (Math.abs(e) > MISMATCH) { this.wheelOn = false; return; }
    if (d.f >= 1 && p > 0.95) return; if (d.locked && e > 0) return;
    const dir = e > 0 ? 1 : -1, end = p === 1 ? 1 : p === 0 ? -1 : 0, need = end && (this.dir === end || this.rest.t > REST) ? 0 : d.f <= 0 ? START : dir !== this.dir || d.f > LOCK && dir < 0 ? REVERSE : 0.0008; if (Math.abs(e) <= need) return; // hand tremor must not count as a re-sheath. At either end the valve goes all the way, or it would never let go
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
