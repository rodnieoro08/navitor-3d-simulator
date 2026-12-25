// The guide: from the state of the case it works out the ONE next thing to do, which control does it, and why. Pure logic, no DOM, so it can be tested in Node.
// The same task list drives "Show me", which performs a step with the real physics and the real controls.
import { DEV } from './device.js';
import { CASE, clamp, wrap60, R2D, beamDir } from './util.js';
import { PHASES } from './sim.js';

export const VIEWS = {
  ap: { name: 'Straight', sub: 'AP 0', lao: 0, cra: 0 },
  arch: { name: 'Arch view', sub: 'LAO 40', lao: 40, cra: 0 },
  overlap: { name: 'Cusp overlap', lao: CASE.cuspOverlapPlan.lao, cra: CASE.cuspOverlapPlan.cra, t: CASE.cuspOverlapTrue },
  three: { name: '3-cusp view', lao: CASE.threeCuspPlan.lao, cra: CASE.threeCuspPlan.cra, t: CASE.threeCuspTrue },
};
const near = (S, v, tol) => Math.abs(S.carm.tLao - v.lao) <= tol && Math.abs(S.carm.tCra - v.cra) <= tol;
// the second look at the tabs: whichever named view stands further from the first one
const acrossFrom = (S) => { const a = S.chk.tabViews[0], off = (v) => Math.abs(beamDir(VIEWS[v].lao, VIEWS[v].cra).dot(a)); return off('three') < off('overlap') ? 'three' : 'overlap'; };
const viewTask = (key) => ({
  id: 'view-' + key, label: key === 'overlap' ? 'Cusp-overlap view' : '3-cusp view', control: 'view', view: key,
  done: (S) => { const v = S.viewInfo(); return key === 'overlap' ? v.cuspOverlap : v.threeCusp; },
  text: (S) => {
    const V = VIEWS[key], v = S.viewInfo(), moving = Math.abs(S.carm.tLao - S.carm.lao) + Math.abs(S.carm.tCra - S.carm.cra) > 0.6;
    if (moving) return 'The C-arm is moving…';
    if (near(S, V, 16)) return 'Now fine-tune: drag the yellow dot into the green circle until the annulus is flat.';
    return `Tap ${V.name} to turn the C-arm.`;
  },
  why: key === 'overlap' ? 'In this view the right and left cusps overlap and the non-coronary cusp stands alone on the left. That is the cusp you measure depth from. The planned angle comes from CT. The last few degrees are always adjusted on the table.' : 'This view shows all three cusps side by side, so you can see the left cusp side that cusp overlap hides.',
});
const pct = (S) => Math.round(S.dev.f * 100);
const ringTask = (id, label, err, tol, text, why) => ({ id, label, control: 'ring', done: (S) => Math.abs(err(S)) <= tol, text, why, err });

// text: what to do now (one sentence). why: one or two sentences behind a "Why?" button.
export const TASKS = {
  1: [
    { id: 'look', label: 'Look at the route', control: 'tap', action: 'iliac', button: 'Iliac angiogram', optional: true, done: (S) => S.flags.preAngio || S.dev.s > S.lm.cfa + 30, text: () => 'Take a picture of the iliac artery to see the route.', why: 'A small puff of contrast shows the calcified bend before you reach it.' },
    { id: 'in', label: 'Round the bend and into the aorta', control: 'advance', twist: true, done: () => false, progress: (S) => (S.dev.s - S.lm.skin) / (S.lm.bif + 55 - S.lm.skin), text: (S) => (S.dev.s > S.lm.plaque - 45 && S.dev.s < S.lm.plaque + 30 ? 'Keep holding: the slow twist helps it past the calcium.' : 'Hold Advance until the capsule is in the aorta.'), why: 'The system goes in over the stiff wire with its own sheath. Hold the wire still, twist slowly, and never push against resistance.' },
  ],
  2: [
    { id: 'level', label: 'Level with the annulus', control: 'advance', done: (S) => S.dev.s >= S.lm.check - 7, progress: (S) => (S.dev.s - S.lm.bif - 55) / (S.lm.check - S.lm.bif - 55), text: () => 'Hold Advance until the markers reach the yellow line.', why: 'The marker pattern is checked in the descending aorta at the same height as the annulus.' },
    ringTask('turn', '2 markers inner, 1 outer', (S) => S.rotErr2(), 11, () => 'Turn the system until the three red dots sit in the green zones.', 'Two markers on the inner curve and one on the outer brings the posts close to the native commissures after the arch. That keeps the coronaries easy to reach later.'),
    { id: 'confirm', label: 'Rotation confirmed', control: 'tap', action: 'confirmRotation', button: 'Confirm rotation', ring: true, done: (S) => S.chk.rot2, text: () => 'All three are in place. Confirm the rotation.', why: 'You will check it again at the valve, because the arch can turn the shaft a little.' },
  ],
  3: [{ id: 'arch', label: 'Round the arch', control: 'advance', done: () => false, progress: (S) => (S.dev.s - S.lm.check) / (S.lm.ascDone - S.lm.check), text: (S) => (S.dev.s > S.lm.ascTop ? 'Nearly there: keep holding, down the ascending aorta.' : 'Hold Advance and follow the wire round the arch.'), why: 'A little tension on the wire keeps the capsule in the middle, away from the outer wall of the arch.' }],
  4: [
    viewTask('overlap'),
    { id: 'cross', label: 'Marker on the annulus', control: 'advance', both: true, done: (S) => S.p4Ready(), progress: (S) => 1 - clamp(-S.sysZ() / 45, 0, 1), text: (S) => { const z = S.sysZ(); return S.chk.crossed && z > 1.5 ? `${z.toFixed(0)} mm too deep. Hold Pull back a little.` : `Hold Advance until the shaft marker is on the yellow line. ${Math.max(0, -z).toFixed(0)} mm to go.`; }, why: 'The IFU says to line up the inner-shaft marker with the annulus first, then the inflow edge of the valve with the bottom of the non-coronary cusp.' },
    ringTask('posts', 'Posts lined up', (S) => S.alignErr(), 12, () => 'Turn until one marker stands alone on the right and two overlap on the left.', 'The arch has shifted the rotation. In a 2026 study of 36 patients, fine-tuning it after the arch gave better alignment than setting it only in the descending aorta.'),
    { id: 'confirm', label: 'Alignment confirmed', control: 'tap', action: 'confirmAlign', button: 'Confirm alignment', ring: true, done: (S) => S.chk.alignConfirmed, text: () => 'The posts match the native commissures. Confirm it.', why: 'Posts that line up with the native commissures stay clear of the coronary openings.' },
  ],
  5: [
    { id: 'gap', label: 'Gap at the nosecone closed', control: 'micro', when: (S) => S.dev.gap > 0, done: (S) => !(S.dev.gap > 0), text: () => 'Hold the MICRO wheel to close the gap between the capsule and the nosecone.', why: 'After a full re-sheath a gap can be left behind the nosecone. The IFU says to close it so its edge cannot hurt the tissue.' },
    { id: 'fullback', label: 'Fully re-sheathed', control: 'wheelBack', when: (S) => S.redo && S.dev.f > 0.02, done: () => false, progress: (S) => 1 - S.dev.f / 0.8, text: () => 'Keep holding Re-sheath until the valve is fully back in the capsule.', why: 'The IFU says to re-sheath the valve fully before you move it. You may do this twice.' },
    { ...viewTask('overlap'), when: (S) => S.dev.f < 0.5 },
    { id: 'start', label: 'Marker on the annulus', control: 'advance', both: true, when: (S) => S.dev.f <= 0.05, done: (S) => S.dev.f > 0.05 || Math.abs(S.sysZ() - S.startZ()) <= 0.5, text: (S) => { const z = S.sysZ() - S.startZ(); return z > 0 ? `Pull back ${z.toFixed(1)} mm: start with the marker ${S.startZ() < 0 ? 'just above' : 'on'} the annulus.` : `Advance ${(-z).toFixed(1)} mm: start with the marker ${S.startZ() > 0 ? 'just below' : 'on'} the annulus.`; }, why: 'Where you start decides where the valve lands.' },
    { id: 'pace', label: 'Root steady', control: 'tap', action: 'pace', button: 'Pace at 120', optional: true, when: (S) => S.v.touched && (S.pacing === '120' || (S.v.bounceAmp > 1.6 && S.dev.f < 0.6)), done: (S) => S.pacing === '120', text: () => 'The root is moving a lot. Pace at about 120 to steady it.', why: 'This valve does not need rapid pacing. A steady rate of about 120 is enough when the root moves too much.' },
    { id: 'deploy', label: 'Slowly to the 80% lock', control: 'wheel', done: (S) => S.dev.locked, progress: (S) => S.dev.f / 0.8, text: (S) => { const f = S.dev.f, fast = S.tooFast && S.tooFast(); if (fast) return 'Too fast. Slow down.'; if (f < 0.04) return 'Turn the wheel slowly, in the direction of the arrow. Or hold Deploy.'; if (f < 0.3) return 'The inflow is opening. Keep going slowly.'; if (f < 0.62) return `Watch the non-coronary side settle: ${S.dev.h.toFixed(1)} mm now, 3 mm is the target.`; return 'Nearly at the lock. It clicks, and the valve stops opening there.'; }, why: 'The valve opens from the bottom up. Going slowly gives it time to settle at 3 mm. Up to 80% you can still take it back into the capsule.' },
  ],
  6: [
    { ...viewTask('three'), when: (S) => !S.chk.secondView },
    { id: 'redo', label: 'Re-sheath fully', control: 'wheelBack', when: (S) => S.needRedo && S.needRedo(), done: () => false, progress: (S) => 1 - S.dev.f / 0.8, text: (S) => `${S.redoWhy()} Hold Re-sheath until the valve is fully back in the capsule.`, why: 'The IFU says to re-sheath the valve fully before you move it. You may do this twice.' },
    { id: 'sides', label: 'Both sides at the right depth', control: 'tap', action: 'confirmSecondView', button: 'Confirm both sides', done: (S) => S.chk.secondView, text: (S) => `Left cusp side ${(S.dev.h - S.dev.tilt).toFixed(1)} mm, non-coronary side ${S.dev.h.toFixed(1)} mm. If both are good, confirm.`, why: 'This is your last look before the point of no return. Cusp overlap hides the left cusp side, so you check it here.' },
    { id: 'wire', label: 'Wire at mid-ventricle', control: 'tap', action: 'wireBack', button: 'Pull the wire back', done: (S) => S.wireMid(), text: () => 'Pull the wire back to the middle of the ventricle.', why: 'The IFU asks for this before full release. It takes the push off the valve and keeps the wire off the apex.' },
    { id: 'neutral', label: 'System neutral', control: 'tap', action: 'neutral', button: 'Take off push and pull', done: (S) => S.neutral(), text: () => 'Take the push and pull off the system.', why: 'With no push or pull on the system, the valve stays where it is when the tabs let go.' },
    { id: 'unlock', label: 'Lock button pressed', control: 'lock', action: 'unlock', button: 'Press the lock button', done: (S) => !S.dev.locked, text: () => 'Press the lock button. After this there is no way back.', why: 'The lock stops you from releasing the valve before the position is right.' },
  ],
  7: [{ id: 'finish', label: 'Slowly to the end', control: 'wheel', done: (S) => S.dev.released, progress: (S) => (S.dev.f - 0.8) / 0.2, text: (S) => (S.tooFast && S.tooFast() ? 'Too fast. Slow down.' : S.cfg.finalFast && S.pacing !== 'fast' ? 'The case card asks for rapid pacing now. Then finish the wheel slowly.' : 'Turn the wheel slowly to the end. It clicks when the valve is free.'), why: 'The top of the valve and the three tabs come free in this last part. Slow is still safer.' }],
  8: [
    { id: 'hold', label: 'Wire fixed', control: 'tap', action: 'holdWire', button: 'Fix the wire', when: (S) => !S.wire.hold, done: (S) => S.wire.hold, text: () => 'Fix the wire before anything else moves.', why: 'The wire is your way back in if something goes wrong.' },
    { id: 'tabs', label: 'Three tabs free, two views', control: 'tap', action: 'checkTabs', button: 'Check the tabs', when: (S) => !S.flags.tabsUnchecked, done: (S) => S.chk.tabs, view: null,
      text: (S) => (!S.chk.tabViews.length ? 'Look at the three tabs at the top of the valve. Are they clear of the retainer?' : S.tabAngle() < 55 ? `Now look from about 90° away: tap ${VIEWS[acrossFrom(S)].name}.` : 'Same check in this view.'), viewHint: (S) => (S.chk.tabViews.length && S.tabAngle() < 55 ? acrossFrom(S) : null), why: 'If one tab is still caught, pulling back can drag the valve. The IFU asks for two views at right angles.' },
    { id: 'back', label: 'Back to the descending aorta', control: 'withdraw', done: (S) => S.descOk(), progress: (S) => 1 - clamp((S.dev.s - S.lm.archStart + 25) / (S.lm.ann + 26 - S.lm.archStart + 25), 0, 1), text: (S) => (S.dev.s > S.lm.ann - 12 ? 'Hold Pull back. Bring the open tip gently through the valve.' : 'Keep holding: back round the arch to the descending aorta.'), why: 'The nosecone stays open until the capsule is in a straight part of the aorta, well away from the new valve.' },
    { id: 'macro', label: 'Nosecone closed', control: 'macro', done: (S) => S.dev.macro >= 1, progress: (S) => S.dev.macro, text: () => 'Hold the macro slide to close the nosecone.', why: 'A closed tip slides out through the iliac without catching.' },
    { id: 'out', label: 'System out, wire stays in', control: 'withdraw', done: () => false, progress: (S) => 1 - clamp((S.dev.s - S.lm.cfa) / (S.lm.archStart - S.lm.cfa), 0, 1), text: () => 'Hold Pull back until the system is out. The wire stays in.', why: 'Keep the wire in until you have seen the aortogram.' },
  ],
  9: [
    { id: 'aorto', label: 'Aortogram', control: 'tap', action: 'aorto', button: 'Aortogram', done: (S) => S.flags.aortogram, text: () => 'Take the final aortogram: leak, coronaries, position.', why: 'More than a mild leak should be dealt with now, while you still have access.' },
    { id: 'wireout', label: 'Wire and pigtail out', control: 'tap', action: 'removeWire', button: 'Take out wire and pigtail', done: (S) => S.flags.wireRemoved, text: (S) => `Leak: ${S.flags.pvl}. ${S.flags.coronary ? S.flags.coronary.charAt(0).toUpperCase() + S.flags.coronary.slice(1) + '.' : ''} Now take out the wire and pigtail.`, why: 'The valve looks good, so the wire is no longer needed.' },
    { id: 'angio', label: 'Iliac angiogram', control: 'tap', action: 'iliac', button: 'Iliac angiogram', done: (S) => S.flags.iliacAngioEnd, text: () => 'Check the iliac and femoral arteries for bleeding.', why: 'Damage to the access artery is one of the commonest serious complications of TAVI.' },
    { id: 'close1', label: 'First closure device', control: 'tap', action: 'preclose', button: 'First closure device', done: (S) => S.flags.preclose >= 1, text: () => 'Tighten the first closure device.', why: 'A hole this size usually needs two sutures.' },
    { id: 'close2', label: 'Second closure device', control: 'tap', action: 'preclose', button: 'Second closure device', done: (S) => S.flags.preclose >= 2, text: () => 'Tighten the second closure device.', why: 'The two sutures cross, so the hole closes evenly.' },
    { id: 'hemo', label: 'Bleeding stopped', control: 'tap', action: 'hemostasis', button: 'Check the bleeding has stopped', done: (S) => S.flags.hemostasis, text: () => 'Check that the bleeding has stopped, and finish.', why: 'Only now is the case over.' },
  ],
};

export function guide(S) {
  const step = PHASES[S.phase - 1], all = TASKS[S.phase].filter(t => !t.when || t.when(S)); let now = null; const checks = [];
  for (const t of all) { const ok = !!t.done(S); checks.push({ id: t.id, label: t.label, ok, optional: !!t.optional }); if (!ok && !now) now = t; }
  if (S.finished || !now) return { step, checks, now: null };
  const why = typeof now.why === 'function' ? now.why(S) : now.why, p = now.progress ? clamp(now.progress(S), 0, 1) : null;
  return { step, checks, now: { id: now.id, text: S.fx ? S.fx.coach : now.text(S), why, control: now.control, action: now.action, button: now.button, view: now.viewHint ? now.viewHint(S) : now.view, ring: !!now.ring || now.control === 'ring', twist: !!now.twist, both: !!now.both, optional: !!now.optional, progress: p, problem: !!S.fx } };
}
// one-tap actions used by the guide's main button
export function doAction(S, a) {
  const A = S.act; switch (a) {
    case 'iliac': return A.aortogram('iliac'); case 'aorto': return A.aortogram('root'); case 'pace': return A.setPacing('120'); case 'holdWire': return A.setHold(true); case 'wireBack': return A.wireBack(); case 'neutral': return A.neutral();
    default: return A[a] && A[a]();
  }
}

// ---------------------------------------------------------------- "Show me": performs the current step at a watchable pace, then hands back
export class Demo {
  constructor(S) { this.S = S; this.on = false; }
  start() { const S = this.S; if (S.finished) return false; this.on = true; this.phase = S.phase; this.wait = 0.5; this.last = ''; this.saved = S.cfg.assist; S.cfg.assist = true; S.input = {}; return true; }
  stop(done = false) { const S = this.S; if (!this.on) return; this.on = false; S.input = {}; S.cfg.assist = this.saved; this.using = null; if (done) { S.flags.shown = S.flags.shown || {}; S.flags.shown[this.phase] = true; S.log('phaseShown', { phase: this.phase }); S.emit('shown', this.phase); } }
  tick(dt) {
    const S = this.S; if (!this.on) return false; if (S.finished || S.phase !== this.phase) { if (!(this.phase === 6 && S.phase === 5) && !(this.phase === 5 && S.phase === 4)) { this.stop(true); return false; } }
    S.input = {}; if (S.fx) return true; const g = guide(S).now; if (!g) { this.stop(true); return false; }
    if (g.id !== this.last) { this.last = g.id; this.wait = g.control === 'tap' || g.control === 'lock' ? 1.1 : 0.45; this.sent = null; } this.using = g.control; this.wait -= dt; if (this.wait > 0) return true; const I = S.input;
    switch (g.control) {
      case 'advance': { const tol = S.phase === 5 ? 0.3 : 0.6, z = S.sysZ(), t = S.phase === 5 ? S.startZ() : 0; if (g.both && S.phase >= 4 && (S.phase === 5 || S.chk.crossed)) I.adv = z > t + tol ? -1 : z < t - tol ? 1 : 0; else I.adv = 1; if (g.twist) I.twirl = 1; break; }
      case 'withdraw': I.adv = -1; break;
      case 'ring': { const e = S.phase === 2 ? S.rotErr2() : S.alignErr(); I.rot = -Math.sign(e) * clamp(Math.abs(e) / 12, 0.25, 1); break; }
      case 'view': case 'tap': case 'lock': {
        if (g.view) { const v = VIEWS[g.view]; if (this.sent !== g.view) { this.sent = g.view; S.act.setCarm(v.t.lao, v.t.cra, false); } if (g.control === 'view' || g.id === 'tabs') return true; }
        this.sent = null; doAction(S, g.action); this.wait = 1.3; break; }
      case 'wheel': I.deploy = 1; if (S.phase === 5) I.deployMed = 1; break;
      case 'wheelBack': I.deploy = -1; I.deployMed = 1; break;
      case 'micro': S.act.microStep(1.6 * dt); break;
      case 'macro': I.macro = 1; break;
      default: break;
    }
    return true;
  }
}
// angle between the current view and the first tab view
export const tabAngle = (S) => { const a = S.chk.tabViews[0]; if (!a) return 0; return Math.acos(clamp(Math.abs(beamDir(S.carm.lao, S.carm.cra).dot(a)), 0, 1)) * R2D; };
export { DEV, wrap60 };
