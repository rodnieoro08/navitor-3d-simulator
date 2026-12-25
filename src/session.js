// What happened while the valve was being deployed, and the list of finished cases kept in this browser. No DOM, so it can be tested in Node.
import * as PH from './physics.js';

const MM = PH.CONSTANTS.capsuleTravelMm, HZ = 10;
export const SAFE = PH.CONSTANTS.safeSpeedMmS, SAFE80 = PH.CONSTANTS.safeSpeedPost80MmS;
const r = (x, n = 2) => +(+x).toFixed(n);

// Samples the landing 10 times a second. The clock only runs while the wheel moves, so a long look at the 80% stop does not stretch the graph.
export class Recorder {
  constructor(sim) { this.sim = sim; this.reset(); sim.on((ev, d) => this.onSim(ev, d)); }
  reset() { this.points = []; this.marks = []; this.t = 0; this.acc = 0; this.over = 0; this.peak = 0; this.ignored = 0; }
  onSim(ev, d) {
    if (ev === 'reset') this.reset();
    if (!this.points || !this.points.length) return;
    if (ev === 'click' && d === 'lock') this.marks.push({ t: r(this.t), k: 'lock', label: 'Lock' });
    if (ev === 'click' && d === 'unlock') this.marks.push({ t: r(this.t), k: 'unlock', label: 'Unlock' });
    if (ev === 'click' && d === 'released') { // not when the step was skipped: then nobody turned the wheel
      const lock = this.marks.findLast(m => m.k === 'lock'); if (lock && this.t - lock.t < 0.3) return; this.push(this.points.at(-1).v); this.marks.push({ t: r(this.t), k: 'released', label: 'Release' }); }
  }
  push(v = 0) { const d = this.sim.dev; this.points.push({ t: r(this.t), f: r(d.f, 3), v: r(v), n: r(d.h), l: r(d.h - d.tilt) }); }
  sample(dt) { // once per simulation step
    const S = this.sim, d = S.dev; if (S.finished || S.phase < 5 || S.phase > 7 || d.f <= 0.02 || d.released) return;
    const v = S.v.speed * MM, moving = Math.abs(v) > 0.12; if (!moving) return;
    this.t += dt; const lim = d.f < 0.8 ? SAFE : SAFE80; if (v > lim * 1.02) this.over += dt; if (v > this.peak) this.peak = v;
    this.acc += dt; if (this.acc < 1 / HZ - 1e-6) return; this.acc = 0; this.push(v);
  }
  summary() { return { seconds: r(this.t, 1), peak: r(this.peak, 1), over: r(this.over, 1) }; }
}

// ---------------------------------------------------------------- finished cases
export const MAX_CASES = 200;
export function caseRecord(sim, sc, o) {
  const F = sim.flags, s = o.recorder.summary();
  return { at: o.at, trainee: o.trainee || '', mode: o.mode, from: o.from || 1, patient: o.patient || 1, input: o.input, passed: sc.passed, total: sc.total, majors: sc.majors, seconds: Math.round(sim.time), ncc: F.finalDepthNcc == null ? null : r(F.finalDepthNcc, 1), lcc: F.finalDepthLcc == null ? null : r(F.finalDepthLcc, 1),
    align: F.finalAlign == null ? null : Math.round(Math.abs(F.finalAlign)), peak: s.seconds ? s.peak : null, over: s.seconds ? s.over : null, resheaths: F.recapAttempts || 0, leak: F.pvl || '', shown: sc.shown.map(q => q.phase), skipped: sc.skipped.map(q => q.phase), missed: sc.rows.filter(q => !q.pass).map(q => q.title) };
}
export const addCase = (list, c) => [c, ...list].slice(0, MAX_CASES);
// what the home screen shows: the cases of one trainee, or of everybody when no name is given
export function summary(list, trainee = '') {
  const L = list.filter(c => !trainee || (c.trainee || '') === trainee), whole = L.filter(c => !(c.from > 1) && !(c.shown || []).length && !(c.skipped || []).length), miss = {}; for (const c of L.slice(0, 5)) for (const m of c.missed || []) miss[m] = (miss[m] || 0) + 1;
  const weak = Object.entries(miss).sort((a, b) => b[1] - a[1])[0]; return { count: L.length, last: L[0] || null, best: whole.reduce((b, c) => (!b || c.passed > b.passed ? c : b), null), recent: L.slice(0, 12).reverse(), weak: weak ? weak[0] : '' };
}
const COLS = [['Date', c => c.at], ['Trainee', c => c.trainee], ['Mode', c => c.mode], ['Started at step', c => c.from || 1], ['Patient', c => c.patient], ['Controls', c => c.input], ['Passed', c => c.passed], ['Out of', c => c.total], ['Major misses', c => c.majors], ['Case time (s)', c => c.seconds], ['Depth non-coronary (mm)', c => c.ncc], ['Depth left cusp (mm)', c => c.lcc], ['Rotation error (deg)', c => c.align], ['Peak capsule speed (mm/s)', c => c.peak], ['Time above safe speed (s)', c => c.over], ['Re-sheaths', c => c.resheaths], ['Leak', c => c.leak], ['Steps shown', c => c.shown.join(' ')], ['Steps skipped', c => c.skipped.join(' ')], ['Missed', c => c.missed.join('; ')]];
const cell = (v) => { if (v == null) return ''; if (typeof v === 'number') return String(v); let t = String(v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }; // a name must never run as a formula in a spreadsheet
export const toCsv = (list) => [COLS.map(c => c[0]), ...list.map(c => COLS.map(k => k[1](c)))].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
