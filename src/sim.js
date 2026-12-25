// Case state machine + physics-ish model. Pure logic (no rendering).
import * as THREE from 'three';
import { clamp, lerp, smooth, wrap180, wrap60, mulberry32, beamDir, D2R, R2D, CASE } from './util.js';
import { DEV } from './device.js';
import { computeScore } from './scoring.js';
import * as PH from './physics.js';

const v_ph = (S) => S.v.ph;
export const NCC_MIN = 3, LCC_MIN = 2.5, DEPTH_MAX = 4.5;    // mm below the annulus. IFU: about 3 mm, at the non-coronary cusp not less than 3 mm. The left cusp side always sits a little higher
export const PHASES = [
  { n: 1, name: 'Get in', short: 'Get in', goal: 'Take the system through the groin and round the calcified bend.' },
  { n: 2, name: 'Set the rotation', short: 'Rotate', goal: 'Turn the valve so its posts will line up with the native commissures.' },
  { n: 3, name: 'Round the arch', short: 'Arch', goal: 'Follow the wire round the arch and stay in the middle.' },
  { n: 4, name: 'Cross the valve', short: 'Cross', goal: 'Cross, put the marker on the annulus and check the posts again.' },
  { n: 5, name: 'Land the valve', short: 'Land', goal: 'Uncover the valve slowly and land it 3 mm below the annulus.' },
  { n: 6, name: 'Check at 80%', short: 'Check', goal: 'Look at both sides before the point of no return.' },
  { n: 7, name: 'Release', short: 'Release', goal: 'Finish the wheel slowly.' },
  { n: 8, name: 'Take the system out', short: 'Out', goal: 'Check the tabs are free, pull back to the descending aorta, close the nosecone.' },
  { n: 9, name: 'Check and close', short: 'Close', goal: 'Aortogram, wire out, close the artery.' },
];
const LCASE = (t) => t.charAt(0).toLowerCase() + t.slice(1);
export const COACH = {
  1: 'Hold the wire still and advance the system with a slow twist. Keep the capsule central with a little tension on the wire. Never force the calcified bend.',
  2: 'In the descending aorta, level with the annulus: turn the system slowly, the short way, until 2 Vision markers sit on the inner curve and 1 on the outer curve. Then confirm. The arch can undo some of this, so you will check it again at the valve.',
  3: 'Follow the wire round the arch. Keep a little tension on the wire so the capsule does not ride the outer curve, then ease it off in the ascending aorta.',
  4: 'Hold the wire and cross the valve. Centre the shaft, put the inner-shaft marker on the annulus, and check the posts in the cusp-overlap view.',
  5: 'Cusp-overlap view, annulus seen as a flat line. Turn the deployment wheel slowly in the direction of the arrow and watch the non-coronary side: aim for 3 mm. At 80% the lock clicks on and the valve stops opening, even if you keep turning the wheel.',
  6: 'The wheel has clicked into the lock at 80%. You can still re-sheath. Go to the 3-cusp view, check the depth on the left cusp side and the posts, then confirm.',
  7: 'Lock released, so there is no way back. Finish the wheel slowly, in the direction of the arrow, until it clicks at the end.',
  8: 'Keep the wire still. Check that the three tabs are free, then pull the open system back through the valve and round the arch into the descending aorta. Only there close the nosecone with the macro slide.',
  9: 'Aortogram first: leak, coronaries, position. Then wire and pigtail out, a picture of the iliac, two closure devices, and check the bleeding has stopped.',
};
const FX_TEXT = {
  force: ['The capsule buckles against the calcium and the shaft bows.', 'Do not push through resistance. Keep the capsule central and add a slow twist, then advance.'],
  scrapePlaque: ['The capsule tip rides over the calcium.', 'The capsule was not central. Adjust the wire tension before you reach the calcium.'],
  kink: ['The sheath kinks and stops passing your push on.', 'Too much pull on the wire kinks the sheath. Ease the tension and advance gently.'],
  wireLost: ['The wire tip drops out of the left ventricle.', 'Hold the wire whenever the system moves. Re-cross and fix it.'],
  hardRot: ['The shaft winds up and the markers jump.', 'You kept turning the same way. Let the shaft unwind, then turn slowly the short way round.'],
  scrapeArch: ['The system rides the outer curve of the arch.', 'Put a little tension on the wire earlier, so the capsule follows the middle of the arch.'],
  apex: ['The wire tip is jammed in the apex and causes extra beats.', 'Hold the wire while you cross. Pull it back to a soft curve in the ventricle.'],
  frameCatch: ['The nosecone catches the valve frame and the valve jolts.', 'The open tip was off-centre. Keep the wire in the ventricle, use its tension to centre the tip, then pull back slowly.'],
  wirePulled: ['The wire comes back with the system and leaves the ventricle.', 'Fix the wire first, then pull the system back over it.'],
  closure: ['The angiogram shows the artery is not sealed yet.', 'You need both closure devices and a clean angiogram first.'],
};

const SLIP_CLICK = 0.0168; // share of the full wheel travel from one rib of the drawn wheel to the next
export class Sim {
  constructor(F, P) {
    this.F = F; this.P = P; this.path = P.path; this.lm = P.lm;
    this.listeners = [];
    this.cfg = { finalFast: false, assist: false, seed: CASE.seed };   // finalFast: case card asks for rapid pacing at release; assist: wire tension, pressure and wire hold are looked after (guided mode)
    this.reset(false);
  }
  on(fn) { this.listeners.push(fn); }
  emit(ev, data) { for (const fn of this.listeners) fn(ev, data); }
  reset(started = this.started) {
    const lm = this.lm, path = this.path;
    this.rng = mulberry32(this.cfg.seed);
    const r1 = this.rng(), r2 = this.rng(), r3 = this.rng();
    this.started = started; this.time = 0; this.phase = 1; this.finished = false; this.score = null;
    this.carm = { lao: 0, cra: 0, tLao: 0, tCra: 0 };
    this.input = {};
    this.dev = { s: lm.skin + 4, sd: lm.skin + 4, lat: 0, flex: 0, roll: 0, drift: 0, f: 0, macro: 0, locked: false, lockArmed: true, released: false, valveS: null,
      h: 0, tilt: 0, bounce: 0, sealed: false, leafOpen: 0, twist: 0, shift: 0, gap: 0 };
    this.wire = { s: lm.ann + 58, hold: true, removed: false, tension: 0 };
    this.wireVer = 0;
    this.fx = null; this.fxPending = null;
    this.pacing = 'off'; this.press = 0.2; this.wtens = 0.0;
    this.rootDelta = 0;
    this.hidden = { note: '', noteT: 0 };
    this.note = ''; this.noteT = 0;
    this.drift = lerp(15, 40, r1) * (r2 > 0.5 ? 1 : -1); this.driftTotal = this.drift;
    this.roll2 = 38 * (r3 > 0.5 ? 1 : -1);
    this.tiltBase = 0.45 + 0.3 * r3;
    this.v = { ph: PH.createState(), tiltStab: 1, tiltLat: 0, sysFrozen: 0, biasFrozen: 0, extra: 0, tug: 0, tugT: 0, relExtra: 0, speed: 0, lastF: 0, stab: 0, bounceAmp: 0, touched: false, minF: 1, deepFlag: false, tugCount: 0, speedAt80: 0, maxSpeedPost80: 0, alignFrozen: null };
    this.pf = { scrapeM: 0, forceM: 0, kinkM: 0, hardM: 0, resist: 0 }; // meters
    this.p4Hint = false; this.lastSkip = null; this.startBias = 0; this.redo = false; this.releasedAt = null; this.wrongWheelAt = null;
    this.chk = { crossed: false, centered: false, marker: false, alignOk: false, alignConfirmed: false, rot2: false, secondView: false, secondViewDepth: null, tabViews: [], tabs: false };
    this.ev = []; // event log for scoring
    this.flags = { major80: false, rotSetDesc: false, rotErrDesc: null, alignAtConfirm: null, alignFinal: null, pacingEarly: false, pacingWrong: false, pacingLeftOn: false, partialDeepRecapture: 0, fullRecapture: 0, partialHighRecapture: 0, tugs: 0, wheelWrong: 0, nosecWheelTry: 0, macroWrong: 0, wireNotHeld: 0, preAngio: false, iliacAngioEnd: false, aortogram: false, wireRemoved: false, preclose: 0, hemostasis: false, closureFail: 0, stabLow: false, unlockAt: null, finalDepthNcc: null, finalDepthLcc: null, finalAlign: null, pvl: null, coronary: null, pacingUsed: 'off', releasedFast: false, phase8Closed: false, prematureFast: false };
    this.contrast = {}; // name -> {t,max,dur}
    this.setCoach();
    this.emit('reset');
  }
  // ---------- view info ----------
  viewInfo(lao = this.carm.lao, cra = this.carm.cra) {
    const F = this.F, b = beamDir(lao, cra);
    const nb = b.dot(F.n), err = Math.asin(clamp(Math.abs(nb), 0, 1)) * R2D;
    const inpl = b.clone().addScaledVector(F.n, -nb); const az = inpl.lengthSq() > 1e-8 ? F.azOf(inpl.normalize()) : 0;
    const az1 = F.azOf(F.b1), az2 = F.azOf(F.b2);
    const d1 = Math.abs(wrap180(az - az1)), d2 = Math.abs(wrap180(az - az2));
    return { err, az, d1, d2, open: Math.abs(nb), edgeOn: err <= 2.5, cuspOverlap: err <= 2.5 && d1 <= 8, threeCusp: err <= 2.5 && d2 <= 6, edgeLoose: err <= 3.5 };
  }
  alignErr() { return wrap60(this.dev.roll + this.dev.drift); }
  rotErr2() { return wrap60(this.dev.roll); }
  // ---------- helpers ----------
  // A fresh case that opens at step n. The steps before it are done well by the simulator and stay off the score sheet, so this is neither a skip nor a miss.
  startAt(n) {
    if (this.phase !== 1 || !(n > 1 && n <= 9)) return false;
    const F = this.flags, c = this.chk; while (this.phase < n) this.skipPhase();
    F.skipped = {}; F.startAt = n; F.alignSkipped = false; this.lastSkip = null; this.ev = []; this.time = 0;
    if (n >= 5) { c.alignConfirmed = true; F.alignAtConfirm = this.alignErr(); }
    if (n >= 7) { c.secondView = true; F.wireMidAtUnlock = F.neutralAtUnlock = true; F.unlockAt = 0; const v = this.carmFor('threecusp'); this.act.setCarm(v.lao, v.cra, true); }
    this.setCoach(); this.say(`You start at step ${n}. The steps before it are done for you.`, 6); return true;
  }
  setCoach() {
    let c = COACH[this.phase]; const F = this.flags, k = this.chk;
    if (this.phase === 6) c = k.secondView ? 'Both sides and the posts are fine. Now pull the wire back to the middle of the ventricle, keep the system neutral, and press the lock button (U) to unlock.' : COACH[6] + ' Unlocking without this check is a major miss.';
    if (this.phase === 4 && this.p4Ready()) c = 'Crossed, centred and on the annulus. Now check the post alignment and confirm it. You can continue without the alignment check, but that is a scored miss.';
    if (this.phase === 5 && (F.alignSkipped || F.skipNoCross || F.skipNoCentre || F.skipNoMarker)) { const m = []; if (F.alignSkipped) m.push('the alignment check at the annulus'); if (F.skipNoCross) m.push('crossing the valve'); if (F.skipNoCentre) m.push('centring the shaft'); if (F.skipNoMarker) m.push('putting the marker on the annulus'); c = COACH[5] + ' You skipped ' + m.join(', ') + ', which is scored as a miss.' + ((F.skipNoCross || F.skipNoCentre || F.skipNoMarker) ? ' Deploying is not blocked, but the valve will land wherever the system is now.' : ''); }
    if (this.phase === 8) { const st = this.macroState();
      if (st === 'locked') c = 'Release done. Keep the wire still and check the three tabs are free. Then pull the open system, nosecone still open, back through the valve and round the arch into the descending aorta. The macro slide stays locked until you are there.';
      else if (st === 'ready') c = 'You are in the descending aorta, clear of the arch. Now close the nosecone: hold the macro slide.';
      else if (st === 'closed') c = 'Nosecone closed. Keep the wire still and pull the system out.'; }
    if (this.lastSkip && this.lastSkip.to === this.phase && !this.finished) c += this.lastSkip.shown ? '' : ` (Step ${this.lastSkip.from} was skipped by you and is marked on the score sheet.)`;
    if (this.lastBack && this.lastBack.to === this.phase && !this.finished) c += ` (You went back from step ${this.lastBack.from}. That is not a miss, but earlier misses stay on the score sheet.)`;
    this.coach = c;
  }
  say(t, secs = 5) { this.note = t; this.noteT = secs; this.emit('note', t); }
  log(type, detail = {}) { this.ev.push({ t: +this.time.toFixed(1), phase: this.phase, type, ...detail }); }
  setPhase(p) { if (p === this.phase) return; this.phase = p; this.setCoach(); this.log('phase', { to: p }); this.emit('phase', p); }
  sysZ() { return this.dev.s - DEV.noseL - this.lm.ann; }
  inRoot() { return this.dev.s > this.lm.ann - 60; }
  rootBlend() { return smooth(this.lm.ann - 70, this.lm.ann - 38, this.dev.s); }
  wireAdv() { return (this.wire.s - (this.lm.ann + 58)) / 25; }
  fail(type, o = {}) {
    if (this.fx) return;
    const [fluoro, coach] = FX_TEXT[type];
    this.fx = { type, t: 0, s: o.s ?? this.dev.s, fluoro, coach, retry: o.retry, tag: o.tag };
    this.log('fail', { fail: type, tag: o.tag, at: Math.round(this.dev.s) });
    this.say(coach, 8);
    this.emit('fail', this.fx);
  }
  // ---------- one-shot actions ----------
  act = {
    nudgeCarm: (dl, dc) => { this.carm.tLao = clamp(this.carm.tLao + dl, -60, 60); this.carm.tCra = clamp(this.carm.tCra + dc, -40, 40); },
    setCarm: (lao, cra, snap = true) => { this.carm.tLao = clamp(lao, -60, 60); this.carm.tCra = clamp(cra, -40, 40); if (snap) { this.carm.lao = this.carm.tLao; this.carm.cra = this.carm.tCra; } },
    rotateStep: (deg) => { this.rotate(deg); },
    microStep: (mm) => this.micro(mm), // negative = fine recapture
    flexSet: (x) => { if (!this.fx) this.dev.flex = clamp(x, 0, 1); },
    wheel: (df) => this.wheel(df),
    wheelMm: (mm) => this.wheel(PH.fractionFromMm(mm)), // capsule retraction in mm (+ deploy)
    wheelTurns: (t) => this.wheel(PH.fractionFromMm(PH.mmFromTurns(t))), // wheel turns with the arrow (+): counterclockwise seen from behind the handle
    // tap-to-step: the capsule glides to (target + mm) at the safe wheel speed through wheel(), so the lock, phase gates and speed rules all apply
    stepMm: (mm) => { const I = this.input; const base = I.sliderTarget != null ? I.sliderTarget : this.dev.f; this.flags.tapSteps = (this.flags.tapSteps || 0) + 1; I.sliderTarget = clamp(base + PH.fractionFromMm(mm), 0, 1); this.stepExact = true; },
    unlock: () => this.unlock(),
    lockToggle: () => { if (this.dev.locked) this.unlock(); else this.say('The deployment lock engages by itself at 80%.'); },
    toggleHold: () => { this.wire.hold = !this.wire.hold; this.say(this.wire.hold ? 'Wire fixed - good.' : 'Wire is free: it will travel with the system.', 3); },
    setHold: (v) => { this.wire.hold = !!v; },
    setPacing: (m) => this.setPacing(m),
    setPress: (x) => { this.press = clamp(x, 0, 1); },
    setWireTension: (x) => { this.wtens = clamp(x, 0, 1); },
    tug: () => this.tug(),
    confirmRotation: () => this.confirmRotation(),
    confirmAlign: () => this.confirmAlign(),
    skipAlign: () => this.proceedToLanding(),
    skipPhase: () => this.skipPhase(), startAt: (n) => this.startAt(n),
    backPhase: () => this.backPhase(),
    finishNow: () => this.finishNow(),
    confirmSecondView: () => this.confirmSecondView(),
    checkTabs: () => this.checkTabs(),
    wireBack: () => { this.input.wireTo = Math.max(this.lm.ann + 46, this.dev.s + 14); },   // never back inside the nosecone
    neutral: () => { this.press = 0.5; this.wtens = 0.3; },
    tension: (x) => { if (!this.fx) this.dev.flex = clamp(x, 0, 1); },
    macroTry: () => this.macroTry(),
    aortogram: (where) => this.aortogram(where),
    inject: () => this.inject(),
    removeWire: () => this.removeWire(),
    preclose: () => this.preclose(),
    hemostasis: () => this.hemostasis(),
    setCard: (o) => { Object.assign(this.cfg, o); this.say('Case card updated.', 2); },
  };
  rotate(deg) { // discrete rotation (used by tests and key taps)
    if (this.fx) return; const dt = 0.05; const rate = deg / dt; this.rotRate = 25; this.applyRotation(rate, dt, true); this.rotRate = 0; this.dev.twist *= 0.5;
  }
  // MICRO wheel (IFU): closes the gap between the valve capsule and the nosecone, for example after a full re-sheath. mm > 0 turns it with the arrow (closes the
  // gap), mm < 0 turns it back until it stops. It never deploys or re-sheaths the valve and never moves the whole system.
  micro(mm) {
    if (!mm || this.fx) return false; const d = this.dev;
    const refuse = (t) => { this.flags.microWrong = (this.flags.microWrong || 0) + 1; this.say(t, 5); return false; };
    if (this.phase === 8) return refuse('The MICRO wheel only closes a small gap at the nosecone. After release, use the macro slide.');
    if (this.phase === 7 || d.released) return refuse('You are past the lock. The MICRO wheel does nothing for the valve now: finish with the deployment wheel.');
    if (d.f > 0.02) return refuse('The MICRO wheel closes the gap between the capsule and the nosecone. It does not deploy or re-sheath the valve: use the deployment wheel.');
    if (d.gap <= 0) return refuse('There is no gap to close between the capsule and the nosecone.');
    if (mm < 0) { this.say('Turn the MICRO wheel with the arrow to close the gap first, then back until it stops.', 4); return false; }
    d.gap = Math.max(0, d.gap - mm); if (d.gap === 0) { this.log('gapClosed'); this.say('Gap closed. Turn the MICRO wheel back until it stops. You can cross and deploy again.', 5); } return true;
  }
  setPacing(m) {
    const prev = this.pacing; this.pacing = m;
    if (m === 'off') return;
    this.flags.pacingUsed = m;
    if (this.phase < 5 || (this.phase === 5 && this.dev.f < 0.2 && !this.v.touched)) { this.flags.pacingEarly = true; this.log('pacingEarly'); this.say('No need to pace yet. Pace only if the root moves too much once the valve touches.', 5); }
    if (m === 'fast') {
      const finalOk = this.cfg.finalFast && this.phase === 7;
      if (!finalOk) { this.flags.pacingWrong = true; this.log('pacingFastEarly'); this.say(this.cfg.finalFast ? 'Rapid pacing is for the final release only.' : 'This valve does not need rapid pacing. Around 120 a minute is enough to steady the root.', 5); }
    }
  }
  tug() {
    if (this.fx || this.phase < 5 || this.phase > 6) { this.say('Pulling the wire only helps while the valve is partly open.', 3); return; }
    const v = this.v, f = this.dev.f;
    this.flags.tugs++;
    if (f > 0.05 && f <= 0.66) { v.tugT = Math.min(v.tugT + 1.2, 3.6); v.tugCount++; this.say('A gentle pull on the wire lets the valve settle.', 3); this.log('tug', { f: +f.toFixed(2) }); }
    else if (f > 0.66) { this.say('The valve is anchored, so pulling the wire does nothing useful now.', 4); this.log('tugAnchored'); }
    else this.say('The valve is still in the capsule.', 3);
  }
  wheel(df) { // df = change of deployment fraction requested by the wheel (+ deploy, - resheath)
    if (this.fx || !df) return false;
    const d = this.dev, v = this.v;
    if (this.phase === 4 && df > 0 && this.p4Ready()) { this.proceedToLanding(); }
    if (this.phase < 5) { this.say('Not yet. Cross the valve first, then deploy.', 3); this.flags.wheelWrong++; return false; }
    if (this.phase === 8 && this.time - (this.releasedAt ?? -9) < 2) return false;      // still turning the wheel as the valve lets go: not a mistake
    if (this.phase === 8 || this.phase === 9) { if (this.time - (this.wrongWheelAt ?? -9) < 1.5) return false; this.wrongWheelAt = this.time; this.flags.nosecWheelTry++; this.say('That wheel does not close the nosecone. Use the macro slide, in the descending aorta.', 5); this.log('wheelForNose'); return false; }
    if (df > 0) {
      if (v.resheathing && d.f > v.minF + 0.004) {
        if (v.deepAtResheath) { if (v.minF > 0.06) { this.flags.partialDeepRecapture++; this.log('partialDeepRecapture', { minF: +v.minF.toFixed(2) }); this.say('To move the valve, re-sheath it fully first. A partial re-sheath is not enough.', 9); } else { this.flags.fullRecapture++; this.log('fullRecapture'); } }
        else if (v.minF > 0.05) { this.flags.partialHighRecapture++; this.log('partialRecapture', { minF: +v.minF.toFixed(2) }); this.say('To move the valve, re-sheath it fully first. A partial re-sheath is not enough.', 7); }
        v.resheathing = false; v.deepAtResheath = false;
      }
      this.redo = false;
      if (d.locked) { // the real wheel does not stop here: it turns on and clicks, and the valve stays where it is until the lock button is pressed
        const n = Math.floor((d.slip || 0) / SLIP_CLICK); d.slip = (d.slip || 0) + df; if (Math.floor(d.slip / SLIP_CLICK) !== n) this.emit('click', 'slip');
        this.say(this.chk.secondView ? 'The lock is on: the wheel clicks, but the valve does not move. Press the lock button to unlock, then carry on with the wheel.' : 'The lock is on at 80%: the wheel clicks, but the valve does not move. You can still go back, so check both sides first.', 5); return false;
      }
      if (d.f <= 0.02) { // starting
        // v15: unsheathing is ALWAYS allowed in phase 5. Prerequisites that are not met are recorded as scored misses (not blocked); the valve then lands where the system really is.
        if (!v.started) { v.started = true; this.startDeploy(); }
      }
      const nf = d.f + df;
      if (nf >= 0.8 && d.lockArmed && !d.released) { d.f = 0.8; d.locked = true; d.lockArmed = false; this.flags.stabAt80 = this.v.stab; this.log('lockEngaged'); if (this.phase === 5) { this.chk.secondView = false; this.flags.autoAdvance56 = (this.flags.autoAdvance56 || 0) + 1; this.setPhase(6); this.say('Click: the lock is on at 80%. You can still go back.', 5); } else this.say('Click: the lock is on at 80%. You can still re-sheath.', 4); this.emit('click', 'lock'); }
      else d.f = Math.min(1, nf);
    } else {
      if (d.f > 0.8 + 1e-6) { this.say('Past the lock. The valve can no longer be re-sheathed.', 4); return false; }
      if (d.released) return false;
      // resheath
      if (d.f > 0.02 && !v.resheathing) { v.resheathFrom = d.f > 0.6 ? this.sideVerdict() : null; this.redo = !!(v.resheathFrom && (v.resheathFrom.deep || v.resheathFrom.high)); v.resheathing = true; v.recapFrom = d.f; v.deepAtResheath = this.depthNow() > 4.6; v.minF = d.f; this.flags.recapAttempts = (this.flags.recapAttempts || 0) + 1; this.log('resheath', { n: this.flags.recapAttempts, f: +d.f.toFixed(2) });
        if (this.flags.recapAttempts > PH.CONSTANTS.maxResheaths) { this.flags.resheathOverLimit = (this.flags.resheathOverLimit || 0) + 1; this.say(`Re-sheath ${this.flags.recapAttempts}, and the IFU allows ${PH.CONSTANTS.maxResheaths}. In life you would take the system out and use a new one.`, 8); }
        else if (this.flags.recapAttempts === PH.CONSTANTS.maxResheaths) this.say(`Re-sheath ${this.flags.recapAttempts} of ${PH.CONSTANTS.maxResheaths}. This is the last one the IFU allows.`, 6); }
      const was = d.f; d.f = Math.max(0, d.f + df); if (d.f <= 0.02) v.started = false; v.minF = Math.min(v.minF, d.f); if (was > 0.02 && d.f <= 0.02) { d.gap = 2.4; { const q = v.resheathFrom || {}; this.startBias = q.deep ? -0.5 : q.high ? 0.5 : 0; this.redo = false; } this.log('fullResheath'); this.say('Fully re-sheathed. Now close the gap in front of the capsule with the MICRO wheel.', 7); }
      if (d.locked) { d.locked = false; d.lockArmed = true; this.setCoach(); }
      if (d.f < 0.74) d.lockArmed = true; // hysteresis: a small backwards wobble after Unlock must not re-engage the lock
    }
    return true;
  }
  // v15: first movement of the wheel in phase 5 (valve still fully sheathed). Never refuses; records every skipped prerequisite for the score sheet.
  startDeploy() {
    const d = this.dev, F = this.flags, vi = this.viewInfo(), z = this.sysZ(), miss = [];
    if (this.phase !== 5) return;
    if (d.gap > 0.3) { F.gapOpen = true; miss.push('closing the gap at the nosecone'); } d.gap = 0;
    if (!vi.cuspOverlap) { F.deployNoView = true; miss.push('the cusp-overlap view'); }
    if (z < -2.6) { F.deployNoMarker = true; F.deployNoCross = true; miss.push('the valve across the annulus (it is still above it)'); }
    else if (Math.abs(z) > 2.6) { F.deployNoMarker = true; miss.push('the marker on the annulus (' + Math.abs(z).toFixed(1) + ' mm ' + (z > 0 ? 'too deep' : 'too high') + ')'); }
    if (Math.abs(d.lat) > 2.6) { F.deployOffCentre = true; miss.push('a centred shaft (' + Math.abs(d.lat).toFixed(1) + ' mm off)'); }
    if (!this.wire.hold) { F.deployNoHold = true; miss.push('the wire fixed'); }
    F.deployStarts = (F.deployStarts || 0) + 1;
    if (miss.length) { F.deployUnready = (F.deployUnready || 0) + 1; this.log('deployUnready', { z: +z.toFixed(1), lat: +d.lat.toFixed(1), view: vi.cuspOverlap, hold: this.wire.hold }); this.say('You started to deploy without ' + miss.join(', ') + ', which is scored as a miss. You can still re-sheath fully and start again.', 9); }
  }
  // the wire is back in the middle of the ventricle, clear of the apex and still across the valve
  wireMid() { const z = this.wire.s - this.lm.ann; return !this.wire.removed && z >= 38 && z <= 51; }
  neutral() { return Math.abs(this.press - 0.5) <= 0.13 && Math.abs(this.wtens - 0.3) <= 0.15; }
  unlock() {
    const d = this.dev, F = this.flags;
    if (this.fx) { this.say('Wait for the problem to clear, then press the lock button again.', 3); return; }
    if (!d.locked) { this.say(d.released ? 'Already released.' : d.f > 0.8 ? 'Already unlocked. Keep turning the wheel slowly to the end.' : 'Nothing to unlock yet. The lock engages by itself at 80% of the wheel.', 4); return; }
    d.locked = false; d.lockArmed = false; F.unlockAt = this.time; F.wireMidAtUnlock = this.wireMid(); F.neutralAtUnlock = this.neutral();
    if (!this.chk.secondView) { F.major80 = true; this.log('major80'); this.emit('major', {}); }
    if (this.phase === 6) this.setPhase(7);
    this.setCoach(); this.emit('click', 'unlock');
    this.say(this.chk.secondView ? 'Unlocked. Turn the wheel slowly to the end.' : 'Major miss: you went past 80% without checking both sides in the 3-cusp view. Finish the wheel slowly.', 6);
  }
  depthNow() { return this.dev.h; }
  confirmRotation() {
    if (this.phase !== 2) { this.say('Rotation is set in the descending aorta.', 3); return; }
    const lm = this.lm;
    if (this.dev.s < lm.descStart) { this.say('Advance into the descending aorta first, then set rotation.', 4); return; }
    const e = this.rotErr2();
    if (Math.abs(e) > 15) { this.say(`Not yet: ${Math.abs(Math.round(e))}° to go. You want 2 markers on the inner curve and 1 on the outer.`, 5); this.log('rotNotYet', { err: Math.round(e) }); return; }
    this.chk.rot2 = true; this.flags.rotSetDesc = true; this.flags.rotErrDesc = Math.abs(e);
    this.log('rotConfirmed', { err: +e.toFixed(1) });
    this.say('Rotation set. The arch can shift it, so check it again at the valve.', 6);
    this.setPhase(3);
  }
  p4Ready() { const c = this.chk; return c.crossed && c.centered && c.marker; }
  // Phase 4 -> 5 on the "Skip alignment check" button: ALWAYS proceeds (even if nothing else in phase 4 is satisfied). Whatever was skipped is
  // recorded as a scored miss (alignment, crossing, centring, marker on the plane) and explained by a coach line. Phase 5 keeps its own gates.
  proceedToLanding() {
    if (this.phase !== 4) { this.say('Nothing to skip here.', 3); return false; }
    const c = this.chk, F = this.flags, miss = [], fix = [];
    if (!c.alignConfirmed) { F.alignSkipped = true; miss.push('the post alignment was not re-checked at the annulus'); }
    if (!c.crossed) { F.skipNoCross = true; miss.push('the valve was not crossed'); fix.push('advance until the marker is on the annulus'); }
    else {
      if (!c.centered) { F.skipNoCentre = true; miss.push('the shaft was not centred'); fix.push('centre the shaft'); }
      if (!c.marker) { F.skipNoMarker = true; miss.push('the marker was not on the annulus'); fix.push('put the marker on the annulus'); }
    }
    this.log('phase4Skipped', { align: !c.alignConfirmed, crossed: !!c.crossed, centred: !!c.centered, marker: !!c.marker });
    this.setPhase(5);
    const list = miss.length ? miss.join('; ') : 'nothing was missed';
    this.say(`On to the landing. ${list.charAt(0).toUpperCase() + list.slice(1)}: scored as a miss.` + (fix.length ? ` Before you deploy, ${fix.join(' and ')}.` : ''), 10);
    return true;
  }
  // ---------- Skip phase (learner button) ----------
  // Advances to the next phase from ANY state (also during a fluoro problem). The simulation is put into a consistent, safe state for the next
  // phase (position, flex, rotation, wire, C-arm, deployment), the skipped phase is recorded (flags.skipped) and the proctor sheet marks the rows
  // that phase would have assessed. Deployment is moved by running the real physics at the safe slow wheel rate, so depth / seating stay physical.
  carmFor(kind) { // C-arm angles that give the cusp-overlap or the 3-cusp view for this case
    let best = null;
    for (let lao = -60; lao <= 60; lao += 2) for (let cra = -40; cra <= 40; cra += 2) {
      const vi = this.viewInfo(lao, cra); const ok = kind === 'overlap' ? vi.cuspOverlap : vi.threeCusp; if (!ok) continue;
      const sc = vi.err + (kind === 'overlap' ? vi.d1 : vi.d2) * 0.5 + (Math.abs(lao) + Math.abs(cra)) * 0.01; if (!best || sc < best.sc) best = { lao, cra, sc };
    }
    return best || (kind === 'overlap' ? { lao: -30, cra: -30 } : { lao: 32, cra: 30 });
  }
  centreFlex() { // flex that keeps the shaft central at the current position
    const d = this.dev, lm = this.lm, req = this.path.flexReq(d.s); const reqEff = d.s > lm.ann - 50 ? 0.15 * this.rootBlend() + req * (1 - this.rootBlend()) : req;
    d.flex = clamp(reqEff, 0, 1); d.lat = 0;
  }
  runSim(inp, until, maxFrames = 3000) { // advance the real simulation (no rendering) with held inputs until a condition holds
    const t0 = this.time; this.input = inp; let g = 0;
    while (!until() && g++ < maxFrames) { this.update(1 / 30); if (this.fx) this.fx = null; }
    this.input = {}; this.time = t0;
  }
  landingPosition() { // phase 5 start: valve across the annulus, inner-shaft marker on the plane, centred, wire held, cusp-overlap view
    const d = this.dev, lm = this.lm, c = this.chk;
    if (d.f <= 0.02 && !d.released) {
      d.s = lm.ann + DEV.noseL; d.sd = d.s; d.shift = 0; d.twist = 0; this.centreFlex();
      d.drift = this.driftTotal * smooth(lm.archStart + 30, lm.ascTop + 60, d.s); d.roll -= this.alignErr();
      this.v.alignFrozen = null; this.wire.hold = true; this.wire.s = Math.max(this.wire.s, lm.ann + 58); this.press = 0.5; this.wtens = 0.3;
      const cv = this.carmFor('overlap'); this.act.setCarm(cv.lao, cv.cra, true);
    }
    c.crossed = true; c.centered = true; c.marker = true; c.rot2 = true;
  }
  skipPhase() {
    if (this.finished || this.phase >= 9) return false;
    const from = this.phase, to = from + 1, d = this.dev, lm = this.lm, F = this.flags, v = this.v, c = this.chk;
    this.fx = null; this.fxPending = null; this.input = {}; d.twist = 0;
    F.skipped = F.skipped || {}; F.skipped[from] = true; this.log('phaseSkipped', { from, to });
    this.p4Hint = false;
    if (from === 1) { // femoral entry -> descending aorta, rotation to be set
      d.s = Math.max(d.s, lm.descStart + 10); d.sd = d.s; d.roll = Math.round(d.roll / 120) * 120 + this.roll2; d.lat = 0; this.centreFlex(); this.setPhase(2);
    } else if (from === 2) { // rotation: left neutral (markers 2 outer / 1 inner) but NOT credited
      d.s = clamp(Math.max(d.s, lm.descStart + 10), lm.descStart + 10, lm.archStart - 25); d.sd = d.s; d.roll -= this.rotErr2(); c.rot2 = true; this.centreFlex(); this.setPhase(3);
    } else if (from === 3) { // arch: unflexed in the ascending aorta
      c.rot2 = true; d.s = Math.max(d.s, lm.ascDone + 2); d.sd = d.s; this.centreFlex(); d.flex = Math.min(d.flex, 0.2); this.setPhase(4);
    } else if (from === 4) { // cross and centre -> landing: crossed, centred, marker on the plane (alignment NOT confirmed)
      if (!c.alignConfirmed) F.alignSkipped = true;
      this.landingPosition(); this.setPhase(5);
    } else if (from === 5) { // landing -> 80 % lock, by running the real wheel at the safe slow rate
      this.landingPosition(); this.press = 0.5; this.wtens = 0.3;
      this.runSim({ deploy: 1 }, () => d.locked || this.phase !== 5, 2400);
      if (!d.locked && this.phase === 5) { d.f = 0.8; d.locked = true; d.lockArmed = false; F.stabAt80 = v.stab; this.chk.secondView = false; this.setPhase(6); }
      if (this.phase === 5) this.setPhase(6);
      d.locked = true; d.f = Math.min(d.f, 0.8); c.secondView = false;
    } else if (from === 6) { // 80 % stop -> release phase: unlocked (the second view was not credited, but it is not a MAJOR from this button)
      d.locked = false; d.lockArmed = false; this.wire.s = Math.min(this.wire.s, lm.ann + 46); this.wireVer++; this.setPhase(7);
    } else if (from === 7) { // finish the wheel slowly (physics decides depth) -> released
      d.locked = false; d.lockArmed = false; if (this.cfg.finalFast) this.pacing = 'fast';
      this.runSim({ deploy: 1 }, () => d.released, 2400);
      if (!d.released) { d.f = 1; this.release(); }
      if (this.phase < 8) this.setPhase(8);
    } else if (from === 8) { // nosecone out -> wire in place, closed, out to the access site (closure left undone)
      this.wire.hold = true; d.macro = 1; F.phase8Closed = true; d.flex = 0; d.s = Math.min(d.s, lm.skin - 3); d.sd = d.s; d.lat = 0; F.phase8Done = true;
      this.setPhase(9);
    }
    v.speed = 0; v.lastF = d.f; this.pacing = this.dev.released ? 'off' : this.pacing;
    this.lastSkip = { from, to: this.phase, shown: false };
    this.setCoach();
    this.say(`Step ${from} skipped, and marked on the score sheet. Next: ${LCASE(PHASES[this.phase - 1].name)}.`, 7);
    this.emit('skip', { from, to: this.phase });
    return true;
  }
  // ---------- Back (learner button) ----------
  // Goes to the PREVIOUS phase (2-9) and sets the simulation up in a sensible, self-consistent state for it (mirror of skipPhase). It is NOT a miss: it is logged
  // and listed on the score sheet as information ("Went back to phase N"). Everything already scored stays scored: counters are never reset, and the rows that
  // are already missed at this moment are remembered (flags.sticky) so that redoing a step cannot turn them into a pass (no farming of a clean sheet).
  resetValveCrimped() { // valve back inside the capsule (phases 4-5): fresh physics, no deployment
    const d = this.dev, v = this.v;
    d.f = 0; d.gap = 0; d.locked = false; d.lockArmed = true; d.released = false; d.valveS = null; d.sealed = false; d.leafOpen = 0; d.macro = 0; d.h = 0; d.tilt = 0; d.shift = 0; d.bounce = 0;
    v.ph = PH.createState(); Object.assign(v, { tiltStab: 1, tiltLat: 0, sysFrozen: 0, biasFrozen: 0, extra: 0, tug: 0, tugT: 0, relExtra: 0, speed: 0, lastF: 0, stab: 0, bounceAmp: 0, touched: false, minF: 1, deepFlag: false, alignFrozen: null, resheathing: false, deepAtResheath: false, started: false });
    this.chk.secondView = false; this.chk.secondViewDepth = null; this.chk.tabs = false; this.chk.tabViews = [];
  }
  markSticky(from) { // rows that are ALREADY missed (and could be overwritten by redoing the step) stay missed
    const F = this.flags; F.sticky = F.sticky || {}; let rows = []; try { rows = computeScore(this, true).rows; } catch (e) { rows = []; }
    const ev = { iliac: true, nose: true, wire: true, rot: from >= 3, stop80: from >= 8, depthNcc: F.finalDepthNcc != null, depthLcc: F.finalDepthNcc != null, align: from >= 8 };
    for (const r of rows) if (ev[r.id] && !r.pass && !F.sticky[r.id]) F.sticky[r.id] = { result: r.result, feedback: r.feedback, major: r.major };
    if (!F.sticky.align && (F.alignSkipped || F.skipNoMarker || F.skipNoCross || F.skipNoCentre)) F.sticky.align = { result: 'The alignment re-check was skipped earlier', feedback: 'You continued without the alignment re-check at the annulus before you went back; going back does not erase that - always repeat the check in cusp overlap before you unsheathe.', major: false };
  }
  backPhase() {
    if (this.finished || this.phase <= 1) return false;
    const from = this.phase, to = from - 1, d = this.dev, lm = this.lm, F = this.flags, c = this.chk, path = this.path;
    this.markSticky(from);
    this.fx = null; this.fxPending = null; this.input = {}; d.twist = 0;
    F.wentBack = F.wentBack || []; F.wentBack.push({ from, to }); this.log('phaseBack', { from, to });
    this.p4Hint = false;
    const place = (s) => { d.s = s; d.sd = s; d.lat = 0; d.shift = 0; };
    const railFlex = (s) => { d.flex = clamp(path.flexReq(s + 8), 0, 1); };
    if (from === 2) { // back to femoral / iliac entry: in the iliac, wire fixed, flexed to the bend
      place(lm.bif + 20); railFlex(d.s); c.rot2 = false; this.setPhase(1);
    } else if (from === 3) { // back to the descending aorta: rotation has to be set (again) before the arch
      c.rot2 = false; place(clamp(Math.min(d.s, lm.archStart - 40), lm.descStart + 10, lm.archStart - 25)); this.centreFlex(); this.setPhase(2);
    } else if (from === 4) { // back to the arch: partway through, flexed to the bend, rotation already set
      c.rot2 = true; Object.assign(c, { crossed: false, centered: false, marker: false, alignConfirmed: false, alignOk: false }); place(lm.archApex - 20); railFlex(d.s); this.setPhase(3);
    } else if (from === 5) { // back to cross-and-centre: valve crimped (fully resheathed), pulled back into the ascending aorta
      this.resetValveCrimped(); Object.assign(c, { crossed: false, centered: false, marker: false, alignConfirmed: false, alignOk: false, rot2: true }); place(lm.ascDone + 2); this.centreFlex(); d.flex = Math.min(d.flex, 0.2); this.setPhase(4);
    } else if (from === 6) { // back to the landing: valve crimped in the root, marker on the annular plane, cusp-overlap view, wire held
      this.resetValveCrimped(); this.landingPosition(); this.setPhase(5);
    } else if (from === 7) { // back to the 80 % stop: re-locked at 80 %, second view to be confirmed again
      if (d.f > 0.8) { let g = 0; while (d.f > 0.8 && g++ < 400) { d.f = Math.max(0.8, d.f - 0.01); this.updateValve(1 / 30); } }
      d.f = Math.min(d.f, 0.8); d.locked = true; d.lockArmed = false; c.secondView = false; c.secondViewDepth = null; this.v.speed = 0; this.v.lastF = d.f; this.setPhase(6);
    } else if (from === 8) { // back to the final release: the valve is un-released to the state just before the last turn (unlocked, ~100 %), nosecone open
      if (this.preRelease) {
        const pr = structuredClone(this.preRelease); this.dev = pr.dev; this.v = pr.v; this.pacing = 'off'; this.press = pr.press; this.wtens = pr.wtens;
        const w = this.wire; this.wire = { ...pr.wire, removed: false }; if (w.s > this.wire.s) this.wire.s = w.s;
      } else { this.resetValveCrimped(); }
      const dd = this.dev; dd.macro = 0; dd.locked = false; dd.lockArmed = false; dd.released = false; dd.valveS = null; dd.sealed = false; dd.leafOpen = 0; dd.sd = dd.s; dd.lat = 0; dd.f = Math.min(dd.f, 0.99); this.chk.tabs = false; this.chk.tabViews = []; this.flags.tabsUnchecked = false;
      this.v.speed = 0; this.v.lastF = dd.f; this.chk.secondView = true; this.wire.hold = true; this.setPhase(7);
    } else if (from === 9) { // back to the nosecone-out phase: released valve, OPEN system in the descending aorta, wire back across the valve as the rail
      d.macro = 0; place(clamp(lm.archStart - 40, lm.bif + 40, lm.archStart - 25)); this.centreFlex(); this.wire.removed = false; this.wire.hold = true; this.wire.s = Math.max(this.wire.s, lm.ann + 58);
      Object.assign(F, { aortogram: false, wireRemoved: false, preAngio: false, iliacAngioEnd: false, preclose: 0, hemostasis: false, pvl: null, coronary: null, phase8Done: false, phase8Closed: false }); this.setPhase(8);
    }
    this.wire.s = Math.max(this.wire.s, this.dev.s + 14); this.wireVer++;
    if (!this.dev.released) this.pacing = this.pacing === 'off' ? 'off' : this.pacing;
    this.lastSkip = null; this.lastBack = { from, to: this.phase };
    this.p8stage = null;
    this.setCoach();
    this.say(`Back to step ${this.phase}: ${LCASE(PHASES[this.phase - 1].name)}. Going back is not a miss, but earlier misses stay.`, 8);
    this.emit('back', { from, to: this.phase });
    return true;
  }
  finishNow() { // phase 9: 'Finish / show score' (closure left undone is flagged as skipped)
    if (this.finished || this.phase !== 9) return false;
    const F = this.flags; if (!F.hemostasis) { F.skipped = F.skipped || {}; F.skipped[9] = true; this.log('phaseSkipped', { from: 9, to: 10 }); }
    this.say('Finished.', 3); this.finish(); return true;
  }
  confirmAlign() {
    if (this.phase !== 4) { this.say('Alignment is checked at the annulus.', 3); return; }
    if (!this.chk.crossed) { this.say('Cross the valve first.', 3); return; }
    const vi = this.viewInfo(); if (!vi.cuspOverlap) { this.say('Check the posts in the cusp-overlap view, with the annulus seen as a flat line.', 4); return; }
    const e = this.alignErr();
    if (Math.abs(e) > 30) { this.say(`The posts are ${Math.abs(Math.round(e))}° off. You want one marker alone on the right and two together on the left.`, 6); this.log('alignNotYet', { err: Math.round(e) }); return; }
    this.chk.alignConfirmed = true; this.flags.alignAtConfirm = e; this.log('alignConfirmed', { err: +e.toFixed(1) });
    this.say('Posts lined up with the native commissures.', 3);
  }
  confirmSecondView() {
    if (this.phase !== 6) { this.say('This check is made at the 80% stop.', 3); return; }
    const vi = this.viewInfo();
    if (!vi.threeCusp) { this.say(vi.edgeOn ? 'The annulus is flat, but this is not the 3-cusp view. You need all three cusps side by side.' : 'Go to the 3-cusp view first, until the annulus is a flat line.', 5); return; }
    const d = this.dev, ncc = d.h, lcc = d.h - d.tilt;
    const bad = [];
    if (lcc < LCC_MIN) bad.push('the left cusp side is too high'); if (ncc < NCC_MIN) bad.push('the non-coronary side is too high');
    if (ncc > 4.5) bad.push('the non-coronary side is too deep'); if (lcc > 4.5) bad.push('the left cusp side is too deep');
    if (Math.abs(this.alignErr()) > 30) bad.push('the posts are not on the commissures');
    if (bad.length) {
      const deep = ncc > 4.5 || lcc > 4.5;
      this.say(`Not yet: ${bad.join(' and ')}. Re-sheath fully, close the gap and start again ${deep ? 'a little higher' : 'a little lower'}.`, 9);
      this.log('secondViewRejected', { ncc: +ncc.toFixed(1), lcc: +lcc.toFixed(1) }); this.flags.secondViewRejects = (this.flags.secondViewRejects || 0) + 1; return;
    }
    this.chk.secondView = true; this.setCoach(); this.chk.secondViewDepth = { ncc, lcc }; this.log('secondViewConfirmed', { ncc: +ncc.toFixed(1), lcc: +lcc.toFixed(1) });
    this.say('Both sides and the posts are fine. Pull the wire back to mid-ventricle, then unlock.', 6);
  }
  // IFU: after release, confirm in two views at right angles that the retainer tabs have left the receptacle
  checkTabs() {
    const c = this.chk, d = this.dev; if (this.phase !== 8 || !d.released) { this.say('Check the tabs after the valve is released.', 3); return false; }
    if (c.tabs) { this.say('The tabs are already checked: all three are free.', 3); return true; }
    if (d.s < d.valveS + DEV.noseL - 12) { this.say('Too late: the system has already moved. Check the tabs before you pull back.', 5); return false; }
    const b = beamDir(this.carm.lao, this.carm.cra);
    if (!c.tabViews.length) { c.tabViews.push(b.clone()); this.log('tabView', { n: 1 }); this.say('Clear in this view. Now look from a second angle, about 90° away.', 6); return false; }
    const a = Math.acos(clamp(Math.abs(b.dot(c.tabViews[0])), 0, 1)) * R2D; if (a < 55) { this.say(`This view is only ${Math.round(a)}° from the first. Turn the C-arm further.`, 5); return false; }
    c.tabViews.push(b.clone()); c.tabs = true; this.setCoach(); this.log('tabsFree', { angle: Math.round(a) }); this.say('Clear in both views: all three tabs are free. Now pull back.', 6); this.emit('click', 'ok'); return true;
  }
  // where the three markers sit in the vessel at the current position: degrees from the inner curve (0 = inner, 180 = outer, + = front)
  markerPattern(roll = this.dev.roll + this.dev.drift) {
    const path = this.path, s = clamp(this.dev.s - 25, 0, this.lm.ann), t = path.tan(s), inner = path.pos(this.lm.ann - 60).sub(path.pos(s)); inner.addScaledVector(t, -inner.dot(t)).normalize(); const front = new THREE.Vector3().crossVectors(t, inner);
    return DEV.commAz.map((az) => { const w = path.azDir(s, az + roll); return Math.atan2(w.dot(front), w.dot(inner)) * R2D; });
  }
  tabAngle() { const a = this.chk.tabViews[0]; return a ? Math.acos(clamp(Math.abs(beamDir(this.carm.lao, this.carm.cra).dot(a)), 0, 1)) * R2D : 0; }
  // the wheel is turning faster than the valve can follow
  tooFast() { return (this.v.speed || 0) * PH.CONSTANTS.capsuleTravelMm > (this.dev.f < 0.8 ? PH.CONSTANTS.safeSpeedMmS : PH.CONSTANTS.safeSpeedPost80MmS) * 1.02; }
  startZ() { return this.startBias || 0; }          // after a valve landed too deep / too high, the next attempt starts a little higher / lower
  sideVerdict() { const n = this.dev.h, l = n - this.dev.tilt; return { n, l, deep: n > 4.5 || l > 4.5, high: n < NCC_MIN || l < LCC_MIN, turned: Math.abs(this.alignErr()) > 30 }; }
  needRedo() { const q = this.sideVerdict(); return this.phase === 6 && !this.chk.secondView && this.viewInfo().threeCusp && (q.deep || q.high) && (this.flags.recapAttempts || 0) < 3; }
  redoWhy() { const q = this.sideVerdict(); return q.deep ? `Too deep (${Math.max(q.n, q.l).toFixed(1)} mm).` : `Too high (${Math.min(q.n, q.l).toFixed(1)} mm).`; }
  // Guided mode: what a good assistant does without being asked. The learner's own input always wins.
  assist(dt) {
    const d = this.dev, lm = this.lm, I = this.input, ph = this.phase, ease = (x, t, r) => x + clamp(t - x, -r * dt, r * dt);
    if (!I.flex) { const s = d.s + (I.adv > 0 ? 8 : I.adv < 0 ? -8 : 0), t = d.s > lm.ann - 50 ? 0.15 * this.rootBlend() + this.path.flexReq(d.s) * (1 - this.rootBlend()) : this.path.flexReq(s); d.flex = ease(d.flex, clamp(ph === 3 && d.s > lm.ascDone - 6 ? Math.min(t, 0.2) : t, 0, 1), 1.4); }
    if (!this.wire.removed && ph < 9) this.wire.hold = true;
    if (ph >= 4 && ph <= 7) { this.press = ease(this.press, 0.5, 0.5); this.wtens = ease(this.wtens, 0.3, 0.4); }
  }
  macroTry() { // used by the on-screen button as a one-shot (hold is via input.macro)
    if (this.dev.f < 1) { this.flags.macroWrong++; this.say('The macro slide closes the nosecone only after the valve is released.', 4); return; }
    if (this.phase === 8 && this.dev.macro < 1 && !this.descOk()) { this.flags.macroEarly = (this.flags.macroEarly || 0) + 1; this.log('macroEarly'); this.say('Pull the open system back into the descending aorta before closing the nosecone.', 6); }
  }
  aortogram(where) {
    if (this.fx) return;
    const lm = this.lm;
    if (where === 'iliac') {
      if (this.phase === 1 || this.phase === 8) { this.contrast.iliac = { t: 0, dur: 7 }; this.flags.preAngio = this.flags.preAngio || this.phase === 1; this.say('There is the route, with calcium on the bend.', 4); return; }
      if (this.phase === 9) {
        if (!this.flags.wireRemoved) { this.say('Remove the wire and pigtail first, then do the iliac angiogram.', 4); return; }
        this.contrast.iliac = { t: 0, dur: 7 }; this.flags.iliacAngioEnd = true; this.log('iliacAngio'); this.say('No bleeding, and the artery is open.', 5); return;
      }
      this.say('The iliac angiogram is for the way in and for the end.', 3); return;
    }
    if (this.phase === 9 || (this.phase === 8 && this.dev.released)) { if (this.wire.removed) { this.say('The pigtail is already out. Do the iliac angiogram.', 4); return; } this.recordAortogram(7); return; }
    this.say('The final aortogram comes at the end. For a quick look now, use Contrast.', 5);
  }
  leak() { // what the completion aortogram shows (only meaningful after release)
    const h = this.flags.finalDepthNcc, hl = this.flags.finalDepthLcc, mn = Math.min(h, hl);
    let pvl = 'trace'; if (mn < LCC_MIN) pvl = mn < 1.8 ? 'moderate' : 'mild'; else if (mn <= 4.5 && Math.abs(this.flags.finalAlign || 0) > 30) pvl = 'mild';
    const a = Math.abs(this.flags.finalAlign || 0);
    const coronary = a <= 15 ? 'both coronaries fill well' : a <= 30 ? 'the coronaries fill, but a post sits close to an opening' : 'a coronary fills late, because a post sits over its opening';
    return { h, hl, mn, pvl, a, coronary };
  }
  recordAortogram(dur = 7) { // completion aortogram: records PVL, coronary fill and depth for the review
    const L = this.leak(); this.flags.aortogram = true; this.flags.pvl = L.pvl; this.flags.coronary = L.coronary;
    this.contrast.root = { t: 0, dur };
    this.contrast.pvlJet = { t: 0, dur, amt: L.pvl === 'moderate' ? 1 : L.pvl === 'mild' ? 0.55 : 0.15 };
    this.contrast.lv = { t: 0, dur, amt: L.pvl === 'moderate' ? 1 : L.pvl === 'mild' ? 0.55 : 0.12 };
    this.contrast.cor = { t: 0, dur, amt: L.a <= 30 ? 1 : 0.35 };
    this.log('aortogram', { pvl: L.pvl, depth: +L.mn.toFixed(1) });
    this.say(`Leak: ${L.pvl}. ${L.coronary.charAt(0).toUpperCase() + L.coronary.slice(1)}. Depth ${L.h.toFixed(1)} mm on the non-coronary side, ${L.hl.toFixed(1)} mm on the left.`, 9);
  }
  inject() { // "Inject contrast (pigtail)": a short puff from the pigtail in the NCC, phases 4-9. Never changes the score rows.
    if (this.fx) { this.say('Wait for the problem to clear, then inject again.', 3); return; }
    if (this.phase < 4) { this.say('Contrast in the root is for later. Use the iliac angiogram for the way in.', 4); return; }
    if (this.wire.removed) { this.say('The pigtail is out. Do the iliac angiogram now.', 4); return; }
    this.flags.injections = (this.flags.injections || 0) + 1; this.log('inject');
    if (this.dev.released && this.flags.finalDepthNcc != null) { // after release: shows the leak, coronary fill and depth; also satisfies the completion aortogram
      this.recordAortogram(5); return;
    }
    this.contrast.root = { t: 0, dur: 5 }; this.contrast.cor = { t: 0, dur: 5, amt: 1 };
    this.say('Contrast from the pigtail shows the root and the coronaries.', 4);
  }
  removeWire() {
    if (this.phase !== 9) return;
    if (!this.flags.aortogram) { this.say('Do the completion aortogram before you remove the wire and pigtail.', 4); return; }
    this.wire.removed = true; this.flags.wireRemoved = true; this.wireVer++; this.log('wireRemoved'); if (this.cfg.assist) { this.carm.tLao = 0; this.carm.tCra = 0; } this.say(this.cfg.assist ? 'Wire and pigtail out. The C-arm goes back to straight for the iliac.' : 'Wire and pigtail out.', 4);
  }
  preclose() {
    if (this.phase !== 9) return;
    if (!this.flags.wireRemoved) { this.say('Remove the wire and pigtail first.', 3); return; }
    if (this.flags.preclose >= 2) { this.say('Both closure devices are already in.', 3); return; }
    this.flags.preclose++; this.log('preclose', { n: this.flags.preclose }); this.say(`Closure device ${this.flags.preclose} of 2 done.`, 3);
  }
  hemostasis() {
    if (this.phase !== 9) return;
    if (!this.flags.wireRemoved) { this.say('Remove the wire and pigtail first.', 3); return; }
    if (this.flags.preclose < 2 || !this.flags.iliacAngioEnd) {
      this.flags.closureFail++; this.fail('closure', { retry: () => { } , tag: 'closure' }); return;
    }
    this.flags.hemostasis = true; this.log('hemostasis'); this.finish();
  }
  finish() {
    this.finished = true; this.score = computeScore(this); this.emit('score', this.score);
  }
  // ---------- held inputs ----------
  hold(name, val) { this.input[name] = val; }
  // ---------- core motion ----------
  maxS() {
    const lm = this.lm, ph = this.phase;
    let m = 1e9;
    if (ph === 1) m = lm.bif + 60;
    if (ph === 2) m = this.chk.rot2 ? 1e9 : this.cfg.assist ? lm.check : lm.archStart - 25;
    if (ph === 4 && this.cfg.assist) m = lm.ann + DEV.noseL;                 // guided: stops with the marker on the annulus
    if (ph === 3) m = lm.ascDone + 12;
    if (!this.wire.removed && this.wire.hold) m = Math.min(m, this.wire.s - 14);
    return m;
  }
  moveS(ds, dt) {
    const d = this.dev, lm = this.lm, ph = this.phase;
    if (!ds || this.fx) return;
    if (ph >= 5 && ph <= 7 && d.f > 0.55) return;
    if (ph === 9) return;
    if (ph === 8 && d.macro > 0 && d.macro < 1 && ds < 0) { this.say('Finish closing the nosecone first.', 3); return; }
    if (ph === 8 && ds < 0 && d.macro < 1 && d.s + ds < this.lm.bif + 20) { if (!this.openStopMsg || this.time - this.openStopMsg > 2) { this.openStopMsg = this.time; this.say('Stop here and close the nosecone with the macro slide before the open tip goes into the iliac.', 5); } return; }
    let ns = d.s + ds;
    if (ph === 8 && ds < 0 && this.cfg.assist && d.macro < 1) ns = Math.max(ns, Math.min(d.s, lm.archStart - 58));   // guided: stops in the descending aorta
    if (ph === 8 && ds < 0 && !this.chk.tabs && !this.flags.tabsUnchecked && ns < d.valveS + DEV.noseL - 8) { this.flags.tabsUnchecked = true; this.log('tabsUnchecked'); this.say('You are pulling back before checking that the three tabs are free. That is a scored miss.', 6); }
    if (ph === 5 && this.cfg.assist && d.f <= 0.05) { // guided: one push stops with the marker on its starting place, from either side. The next push can move it on
      const t = lm.ann + DEV.noseL + this.startZ(); if (this.atStart) return; if ((d.s - t) * (ns - t) < 0) { ns = t; this.atStart = true; }
    }
    const mx = this.maxS();
    if (ns > mx) {
      if (d.s < mx || !this.barrierNote) { this.barrierNote = true; this.say(this.cfg.assist && ph === 2 ? 'Level with the annulus. Now set the rotation.' : this.cfg.assist && ph === 4 ? 'The marker is on the annulus.' : ph === 2 ? 'Set and confirm the rotation before the arch.' : ph === 3 ? 'Ease the wire tension: you are in the ascending aorta.' : ph === 1 ? 'You are in.' : 'The nosecone cannot go past the wire tip.', 4); }
      ns = Math.max(d.s, mx);
    } else this.barrierNote = false;
    if (ph === 8 && ds < 0) { // frame catch check at the inflow plane
      const vs = d.valveS;
      if (d.s > vs - 0.0 && ns <= vs) {
        if (Math.abs(d.lat) > 2.5) {   // the OPEN tip is pulled back through the valve: it must be centred on the wire (flex) or it catches the frame / leaflets
          this.flags.frameCatch = (this.flags.frameCatch || 0) + 1;
          this.fail('frameCatch', { s: vs, tag: 'frame', retry: () => { d.s = vs + DEV.noseL + 8; d.macro = 0; } });
          return;
        }
      }
    }
    if (!this.wire.hold) this.wire.s += (ns - d.s), this.wireVer++;
    d.s = ns;
    this.checkWire();
  }
  checkWire() {
    const w = this.wire, lm = this.lm; if (w.removed) return;
    if (w.s >= lm.ann + 84) { this.flags.wireApex = (this.flags.wireApex || 0) + 1; this.fail('apex', { tag: 'wire', retry: () => { w.s = lm.ann + 58; this.wireVer++; } }); }
    else if (w.s < lm.ann + 20 && this.phase >= 1 && this.phase !== 9) {
      if (this.phase === 8) { this.flags.wirePulled = (this.flags.wirePulled || 0) + 1; this.fail('wirePulled', { tag: 'wire', retry: () => { w.s = lm.ann + 58; this.wireVer++; } }); }
      else { this.flags.wireLostN = (this.flags.wireLostN || 0) + 1; this.fail('wireLost', { tag: 'wire', retry: () => { w.s = lm.ann + 58; this.wireVer++; this.dev.s = Math.min(this.dev.s, Math.max(lm.skin + 4, this.dev.s - 60)); } }); }
    }
  }
  applyRotation(rate, dt, discrete = false) { // rate deg/s
    const d = this.dev, ph = this.phase;
    if (!rate || this.fx) return;
    if (ph >= 5 && d.f > 0.1 && ph < 8) { this.say('The valve is touching now, so do not rotate.', 3); return; }
    if (ph === 9) return;
    d.roll += rate * dt;
    const windPhase = ph === 2 || ph === 4;
    if (windPhase) {
      d.twist += rate * dt * (!discrete && Math.abs(rate) > 60 ? 2 : 1);
      if (Math.abs(d.twist) > 255 && Math.sign(d.twist) === Math.sign(rate)) {
        this.flags.hardRot = (this.flags.hardRot || 0) + 1;
        this.fail('hardRot', { tag: 'rot', retry: () => { d.twist = 0; d.roll -= Math.sign(rate) * 40; } });
      }
    }
  }
  inIliac() { return this.dev.s < this.lm.bif + 40; }
  // phase 8 ordering rule: the OPEN system is withdrawn through the valve, the arch and into the descending aorta; only there is the nosecone closed (macro slide).
  descOk() { return this.dev.s <= this.lm.archStart - 25; }          // nosecone tip distal to the arch -> the whole capsule is in the descending aorta
  macroState() { const d = this.dev; if (this.phase !== 8 || !d.released || d.f < 1) return 'off'; if (d.macro >= 1) return 'closed'; return this.descOk() ? 'ready' : 'locked'; }
  zoneCheck(moving, dt) {
    const d = this.dev, lm = this.lm, path = this.path, ph = this.phase;
    const s = d.s, I = this.input;
    const req = path.flexReq(s);
    const reqEff = s > lm.ann - 50 ? 0.15 * this.rootBlend() + req * (1 - this.rootBlend()) : req;
    let lat = (reqEff - d.flex) * 14;
        d.lat = lat;
    this.reqFlex = reqEff;
    // resistance feel
    let R = 0.25 + 0.25 * req;
    const inPlaque = Math.abs(s - lm.plaque) < 30;
    const rotating = Math.abs(this.rotRate || 0) >= 6 && Math.abs(this.rotRate || 0) <= 50;
    const flexOk = Math.abs(d.flex - req) < 0.26;
    if (inPlaque) { R = (ph === 8 ? 1.0 : 1.5) * (rotating ? 0.62 : 1) * (flexOk ? 0.62 : 1) * (I.fast ? 1.5 : 1); }
    this.pf.resist = R;
    if (!moving) { this.pf.scrapeM = Math.max(0, this.pf.scrapeM - dt * 0.6); this.pf.forceM = Math.max(0, this.pf.forceM - dt * 0.6); this.pf.kinkM = Math.max(0, this.pf.kinkM - dt); return; }
    const iliac = this.inIliac();
    // under-flex scrape (greater curve / plaque)
    const eU = req - d.flex;
    if (inPlaque && Math.abs(d.flex - req) > 0.45) { this.pf.scrapeM += dt * 1.8; }
    else if (eU > 0.3 && s > lm.cfa + 40) { this.pf.scrapeM += (eU - 0.3) * 3 * dt; }
    else this.pf.scrapeM = Math.max(0, this.pf.scrapeM - dt * 0.7);
    if (this.pf.scrapeM >= 1) {
      this.pf.scrapeM = 0;
      if (inPlaque) { this.flags.scrapePlaque = (this.flags.scrapePlaque || 0) + 1; this.flags.iliacEvents = (this.flags.iliacEvents || 0) + 1; this.fail('scrapePlaque', { tag: 'iliac', retry: () => this.retreat(60) }); }
      else if (iliac) { this.flags.iliacEvents = (this.flags.iliacEvents || 0) + 1; this.fail('scrapePlaque', { tag: 'iliac', retry: () => this.retreat(50) }); }
      else { this.flags.archScrape = (this.flags.archScrape || 0) + 1; this.fail('scrapeArch', { tag: 'arch', retry: () => this.retreat(60) }); }
      return;
    }
    // force through calcium
    if (inPlaque && R > 0.8 && Math.abs(d.flex - req) <= 0.45) { this.pf.forceM += (R - 0.8) * 1.0 * dt * (I.fast ? 2 : 1); }
    else this.pf.forceM = Math.max(0, this.pf.forceM - dt * 0.6);
    if (this.pf.forceM >= 1) { this.pf.forceM = 0; this.flags.forceEvents = (this.flags.forceEvents || 0) + 1; this.flags.iliacEvents = (this.flags.iliacEvents || 0) + 1; this.fail('force', { tag: 'iliac', retry: () => this.retreat(60) }); return; }
    // kink
    if (d.flex > 0.93 || (iliac && d.flex - req > 0.6)) this.pf.kinkM += dt * 1.4; else this.pf.kinkM = Math.max(0, this.pf.kinkM - dt);
    if (this.pf.kinkM >= 1) { this.pf.kinkM = 0; this.flags.kinkEvents = (this.flags.kinkEvents || 0) + 1; if (iliac) this.flags.iliacEvents = (this.flags.iliacEvents || 0) + 1; this.fail('kink', { tag: iliac ? 'iliac' : 'arch', retry: () => { d.flex = Math.max(0, req - 0.1); this.retreat(40); } }); }
  }
  retreat(mm) { // back off against the direction of travel
    const d = this.dev, lm = this.lm;
    if (this.phase === 8) { d.s = Math.min(d.s + mm, lm.ann + 60); } else d.s = Math.max(lm.skin + 2, d.s - mm);
    d.flex = clamp(this.path.flexReq(d.s), 0, 1) * 0.9;
  }
  // ---------- per-frame update ----------
  update(dt) {
    if (!this.started) return;
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const c = this.carm, d = this.dev, lm = this.lm, I = this.input, v = this.v;
    // the C-arm turns at 18 deg/s
    { const sp = 18 * dt; c.lao += clamp(c.tLao - c.lao, -sp, sp); c.cra += clamp(c.tCra - c.cra, -sp, sp); }
    if (this.noteT > 0) { this.noteT -= dt; if (this.noteT <= 0) this.note = ''; }
    // contrast timers
    for (const k in this.contrast) { const q = this.contrast[k]; q.t += dt; if (q.t > q.dur) delete this.contrast[k]; }
    if (this.fx) {
      this.fx.t += dt;
      if (this.fx.t > 2.1) { const fx = this.fx; this.fx = null; if (fx.retry) fx.retry(); this.log('retry', { fail: fx.type }); this.say(`Try again. ${fx.coach}`, 7); this.emit('retry', fx); }
      this.updateValve(dt); return;
    }
    if (this.finished) { this.updateValve(dt); return; }
    // translation
    let speed = 0;
    const root = this.phase >= 4 && this.phase <= 7 || (this.phase === 8 && d.s > lm.ann - 60);
    const base = root ? (I.fast ? 24 : 9) : (I.fast ? 75 : 28);
    if (I.adv) speed = I.adv * base; else this.atStart = false;
    let rot = 0;
    if (I.rot) rot = I.rot * (I.rotFast ? 90 : 25);
    if (I.twirl && I.adv) rot = (this.phase === 8 ? -1 : 1) * 25;
    this.rotRate = rot;
    if (I.microHold) this.micro(I.microHold * 1.8 * dt);
    if (this.cfg.assist) this.assist(dt);
    // wire tension that keeps the capsule central (dev.flex: 0 = slack, 1 = pulled tight)
    if (I.flex) d.flex = clamp(d.flex + I.flex * 0.6 * dt, 0, 1);
    // wire
    if (I.wireTo != null) { const g = I.wireTo - this.wire.s; if (Math.abs(g) < 0.3 || this.wire.removed) I.wireTo = null; else { this.wire.s += clamp(g, -14 * dt, 14 * dt); this.wireVer++; } }
    if (I.wire && !this.wire.removed && this.phase !== 9) { this.wire.s += I.wire * 14 * dt; this.wireVer++; this.checkWire(); if (this.fx) return; }
    this.moveS(speed * dt, dt);
    if (this.fx) return;
    this.applyRotation(rot, dt);
    if (this.fx) return;
    // twist relaxation
    if (!rot) d.twist = Math.abs(d.twist) < 20 * dt ? 0 : d.twist - Math.sign(d.twist) * 20 * dt;
    this.zoneCheck(speed !== 0, dt);
    if (this.fx) return;
    // drift of rotation in the arch
    d.drift = this.driftTotal * smooth(lm.archStart + 30, lm.ascTop + 60, d.s);
    // deployment / macro held inputs
    if (I.deploy) { const rate = I.deployFast ? 0.2 : (I.deployMed ? 0.07 : 0.035); this.wheel(I.deploy * rate * dt); }
    if (I.sliderTarget != null) { const tg = I.sliderTarget >= 0.995 ? 1 : I.sliderTarget <= 0.005 ? 0 : I.sliderTarget; const diff = tg - d.f; if (Math.abs(diff) < (tg === 1 || tg === 0 || this.stepExact ? 1e-6 : 0.004)) { I.sliderTarget = null; this.stepExact = false; } else if (!this.wheel(clamp(diff, -0.035 * dt, 0.035 * dt))) { I.sliderTarget = null; this.stepExact = false; } }
    if (I.macro) this.macroStep(dt);
    // wire tension (phase 5-6) and pressure are just state
    this.updateValve(dt);
    this.phaseLogic(dt);
  }
  macroStep(dt) {
    const d = this.dev;
    if (this.phase !== 8 || d.f < 1) { if (!this.macroMsg || this.time - this.macroMsg > 2) { this.macroMsg = this.time; this.flags.macroWrong++; this.say('The macro slide only closes the nosecone, after release.', 4); } return; }
    if (d.macro >= 1) return;
    if (!this.descOk()) { // refused: the open system must first be withdrawn into the descending aorta (a scored miss if you try)
      if (!this.macroMsg || this.time - this.macroMsg > 2) { this.macroMsg = this.time; this.flags.macroEarly = (this.flags.macroEarly || 0) + 1; this.log('macroEarly'); this.say('Pull the open system back into the descending aorta before you close the nosecone.', 6); }
      return;
    }
    d.macro = Math.min(1, d.macro + 0.33 * dt);
    if (d.macro >= 1) { this.flags.phase8Closed = true; this.say('Nosecone closed. Keep the wire still and pull the system out.', 5); this.emit('click', 'closed'); }
  }
  updateValve(dt) {
    const d = this.dev, v = this.v, lm = this.lm, ph = this.phase;
    const f = d.f;
    // speed of the wheel (smoothed df/dt)
    const inst = (f - v.lastF) / Math.max(dt, 1e-4); v.lastF = f; v.speed = lerp(v.speed, inst, clamp(dt * 5, 0, 1));
    const sysLive = this.sysZ();
    if (!d.released) {
      if (f < 0.55) v.sysFrozen = sysLive;
      if (f < 0.75) v.biasFrozen = PH.biasMm(this.press, this.wtens, this.cfg.wireStiffness ?? PH.CONSTANTS.wireStiffness);
      // speed bookkeeping (uncontrolled migration itself is in physics.js)
      if (v.speed > 0 && f > 0.05 && f > 0.8) v.maxSpeedPost80 = Math.max(v.maxSpeedPost80, v.speed);
      if (f < 0.03) { v.extra = 0; v.tug = 0; v.tugT = 0; v.relExtra = 0; }
      v.tug = Math.min(v.tugT, v.tug + 1.4 * dt);
      const stabOK = (this.wire.hold ? 1 : 0.3);
      v.stab = clamp(1 - 1.2 * Math.abs(this.press - 0.5) - 1.2 * Math.abs(this.wtens - 0.3), 0, 1) * stabOK;
      if (f < 0.55) { v.tiltStab = v.stab; v.tiltLat = d.lat; }
      // physics: capsule retraction (mm), progressive frame, foreshortening, seating with stick-slip on each side
      const phc = this.physCtx(dt, sysLive);
      const out = PH.step(v.ph, phc, dt);
      d.h = out.xN; d.tilt = out.xN - out.xL;
      if (f < 0.05) { d.h = sysLive; d.tilt = 0; }
      v.extra = v.ph.extra; v.relExtra = v.ph.pop;
      d.shift = d.h - sysLive;
      this.physOut(out);
      if (f >= 0.22 && !v.touched) { v.touched = true; this.log('touch'); }
      if (f < 0.05) v.touched = false;
      // freeze alignment once the valve is engaged
      if (f >= 0.1 && v.alignFrozen == null) { v.alignFrozen = this.alignErr(); }
      if (f < 0.05) v.alignFrozen = null;
      // bounce
      const pace = this.pacing === 'off' ? 1 : this.pacing === '120' ? 0.45 : 0.15;
      const anch = f >= 0.8 ? 0.4 : 1;
      v.bounceAmp = f < 0.04 ? 1.1 * pace : (3.4 * (1 - 0.75 * v.stab) * pace * anch);
      const hz = this.pacing === 'off' ? 1.25 : this.pacing === '120' ? 2 : 3;
      this.bph = (this.bph || 0) + dt * hz * Math.PI * 2;
      d.bounce = v.bounceAmp * Math.sin(this.bph);
      if (f < 1 && f > 0.1 && v.bounceAmp > 1.6 && this.pacing === 'off' && !v.bounceHint) { v.bounceHint = true; this.say('The root is moving a lot. Pacing at about 120 would steady it.', 6); }
      if (f >= 1) this.release();
      d.sd = d.s + d.shift;
    } else {
      this.bph = (this.bph || 0) + dt * 1.2 * Math.PI * 2; v.bounceAmp = lerp(v.bounceAmp || 0, 1.2, clamp(dt * 1.5, 0, 1)); d.bounce = v.bounceAmp * Math.sin(this.bph);   // the heart keeps beating, the valve moves with it
      d.sd = d.s;
      d.lat = d.lat; // updated in zoneCheck
    }
    d.leafOpen = d.released ? lerp(d.leafOpen, 1, clamp(dt * 1.2, 0, 1)) : 0;
    if (d.released) d.sealed = true;
    this.rootDelta = d.bounce;
  }
  physCtx(dt, sysLive) {
    const d = this.dev, v = this.v, f = d.f;
    return { f, speedMmS: PH.mmFromFractionRate(v.speed), press: this.press, wtens: this.wtens, wireStiff: this.cfg.wireStiffness ?? PH.CONSTANTS.wireStiffness, pacing: this.pacing,
      stab: v.tiltStab, lat: v.tiltLat, tiltBase: this.tiltBase, calc: clamp((this.tiltBase - 0.45) / 0.3, 0, 1), sysFrozen: v.sysFrozen, sysLive, bias: v.biasFrozen, tug: v.tug, root: d.bounce, post80: f > 0.8, cfgFinalFast: this.cfg.finalFast };
  }
  physOut(out) { // publish what the views / handle need
    const d = this.dev, v = this.v, ph = v.ph;
    const e = PH.meanExpansion(ph.rEff);
    d.fv = d.released ? 1 : PH.fractionFromMm(ph.rEff); d.kz = d.released ? 1 : PH.lengthScale(e); d.fore = PH.foreshortening(e);
    d.retractMm = PH.mmFromFraction(d.f); d.turns = PH.turnsFromMm(d.retractMm);
    const t = out.targets; d.grip = t ? t.grip : 0; d.radialN = t ? t.radial : 0; d.hungN = !!ph.stuckN && d.f > 0.2 && t && Math.abs(t.tN - ph.xN) > 0.12; d.hungL = !!ph.stuckL && d.f > 0.2 && t && Math.abs(t.tL - ph.xL) > 0.12;
    d.jump = out.jumpNow || 0;
    d.feel = PH.resheathForce(ph.rEff, d.retractMm, v.speed < -0.002);
  }
  release() {
    const d = this.dev, v = this.v, lm = this.lm;
    if (d.released) return;
    // final release: spring-back / settle in physics.js (an unpaced release pops the valve up toward the aorta)
    if (this.cfg.finalFast && this.pacing !== 'fast') { this.flags.releasedUnpaced = true; this.say('Released without the rapid pacing the case card asks for: the valve jumped up toward the aorta.', 6); }
    if (v.maxSpeedPost80 > 0.09) { this.flags.releasedFast = true; }
    this.preRelease = structuredClone({ dev: this.dev, v: this.v, wire: this.wire, pacing: this.pacing, press: this.press, wtens: this.wtens });   // so 'Back' from phase 8 can restore the unreleased valve
    const rel = PH.release(v.ph, this.physCtx(1 / 30, this.sysZ()), 6);
    d.h = rel.xN; d.tilt = rel.xN - rel.xL; v.extra = v.ph.extra; v.relExtra = v.ph.pop; this.flags.popMm = rel.pop; this.flags.releaseJump = Math.abs(v.ph.pop);
    d.shift = d.h - this.sysZ();
    d.s += d.shift; d.shift = 0; d.sd = d.s;
    d.released = true; d.valveS = d.s - DEV.noseL; d.f = 1; d.locked = false; d.sealed = true;
    this.flags.finalDepthNcc = d.h; this.flags.finalDepthLcc = d.h - d.tilt; this.flags.finalAlign = v.alignFrozen != null ? v.alignFrozen : this.alignErr();
    this.log('released', { ncc: +d.h.toFixed(2), lcc: +(d.h - d.tilt).toFixed(2), align: +this.flags.finalAlign.toFixed(1) });
    if (this.pacing !== 'off') { this.flags.pacingLeftOn = false; this.pacing = 'off'; }
    this.wire.hold = !!this.cfg.assist; // hands were on the handle
    this.releasedAt = this.time; this.input.deploy = 0; this.input.sliderTarget = null;
    this.setPhase(8);
    this.say(this.cfg.assist ? 'Click: the valve is released. The leaflets are working.' : 'Click: the valve is released. Fix the wire before you do anything else.', 7); this.emit('click', 'released');
  }
  phaseLogic(dt) {
    const d = this.dev, lm = this.lm, ph = this.phase, c = this.chk;
    if (ph === 1 && d.s >= lm.bif + 55) {
      d.roll = Math.round(d.roll / 120) * 120 + this.roll2; d.twist = 0;
      this.setPhase(2); this.say('You are in the aorta.', 4);
    }
    if (ph === 3) {
      if (d.s >= lm.ascDone && d.flex <= 0.25) { this.log('archDone'); this.say('Round the arch. The rotation may have shifted, so check it again at the valve.', 6); this.setPhase(4); }
      else if (d.s >= lm.ascDone && d.flex > 0.25) { if (!this.unflexMsg || this.time - this.unflexMsg > 4) { this.unflexMsg = this.time; this.say('You are in the ascending aorta: ease the wire tension.', 3); } }
    }
    if (ph === 4) {
      c.crossed = c.crossed || d.s >= lm.ann + DEV.noseL - 1;
      c.centered = Math.abs(d.lat) <= 2.0 && d.s > lm.ann - 30;
      c.marker = Math.abs(this.sysZ()) <= 1.5 && c.crossed;
      if (c.crossed && c.centered && c.marker && c.alignConfirmed) { this.log('p4done'); this.setPhase(5); }
      else if (c.crossed && c.centered && c.marker && !this.p4Hint) { this.p4Hint = true; this.setCoach(); this.say('Crossed, centred and on the annulus. Now check the posts in the cusp-overlap view.', 7); }
    }
    if (ph === 5 && d.locked) { this.chk.secondView = false; this.setPhase(6); }
    if (ph === 6 && !d.locked && d.f < 0.78) { this.setPhase(5); this.chk.secondView = false; this.say('Back to landing: you are below 80% again.', 4); }
    if (ph === 6) { /* confirm via button */ }
    if (ph === 8 && d.s <= lm.cfa - 4 && d.f >= 1 && d.macro >= 1) {
      this.wire.hold = true; d.s = Math.min(d.s, lm.skin - 3); this.setPhase(9); this.flags.phase8Done = true; this.say('The system is out and the wire is still in place.', 6);
    }
    if (ph === 8) { const st = this.macroState(); if (st !== this.p8stage) { const first = this.p8stage == null; this.p8stage = st; this.setCoach(); if (!first && st === 'ready') this.say('You are in the descending aorta. Stop here.', 6); this.log('p8stage', { stage: st }); } }
    if (ph === 8 && this.pacing !== 'off') { this.pacing = 'off'; }
  }
  snapshot() {
    const d = this.dev, vi = this.viewInfo();
    return { phase: this.phase, started: this.started, finished: this.finished, time: +this.time.toFixed(2), carm: { lao: +this.carm.lao.toFixed(1), cra: +this.carm.cra.toFixed(1) },
      view: { err: +vi.err.toFixed(2), az: +vi.az.toFixed(1), cuspOverlap: vi.cuspOverlap, threeCusp: vi.threeCusp, edgeOn: vi.edgeOn },
      dev: { s: +d.s.toFixed(1), flex: +d.flex.toFixed(2), roll: +d.roll.toFixed(1), drift: +d.drift.toFixed(1), lat: +d.lat.toFixed(2), f: +d.f.toFixed(3), macro: +d.macro.toFixed(2), locked: d.locked, released: d.released, h: +d.h.toFixed(2), tilt: +d.tilt.toFixed(2), hLcc: +(d.h - d.tilt).toFixed(2), bounce: +d.bounce.toFixed(2), sysZ: +this.sysZ().toFixed(2), retractMm: +(d.retractMm || 0).toFixed(2), turns: +(d.turns || 0).toFixed(2), fv: +(d.fv ?? d.f).toFixed(3), fore: +(d.fore || 0).toFixed(2), grip: +(d.grip || 0).toFixed(2), feel: d.feel ? +d.feel.feel.toFixed(2) : 0, zone: d.feel ? d.feel.zone : 'free', jump: +(d.jump || 0).toFixed(2), hungN: !!d.hungN, hungL: !!d.hungL, xN: +(v_ph(this).xN).toFixed(2), xL: +(v_ph(this).xL).toFixed(2) },
      wire: { s: +this.wire.s.toFixed(1), hold: this.wire.hold, removed: this.wire.removed, adv: +this.wireAdv().toFixed(2) }, pacing: this.pacing, press: this.press, wtens: this.wtens, stab: +(this.v.stab || 0).toFixed(2),
      fx: this.fx ? this.fx.type : null, chk: { ...this.chk }, flags: { ...this.flags }, rotErr: +this.rotErr2().toFixed(1), alignErr: +this.alignErr().toFixed(1), resist: +this.pf.resist.toFixed(2), req: +(this.path.flexReq(d.s)).toFixed(2), note: this.note, coach: this.coach,
      lm: this.lm, driftTotal: this.driftTotal, tiltBase: this.tiltBase, gap: d.gap, wireMid: this.wireMid(), assist: !!this.cfg.assist };
  }
}

