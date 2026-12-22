// A real handle, simulated: every reading goes through the text protocol and the controller into the real Sim
import { buildFrame, buildPaths } from '../src/anatomy.js';
import { Sim } from '../src/sim.js';
import { HandleController } from '../src/handle/controller.js';
import { VirtualHandle } from '../src/handle/virtual.js';
import { createHandle } from '../src/handle/index.js';
import { LineReader, encode, decode, SENSOR } from '../src/handle/protocol.js';
globalThis.window = globalThis; globalThis.__sim = { sim: null }; await import('./drv.js');
const D = globalThis.__drv, F = buildFrame(), P = buildPaths(F), dt = 1 / 30; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
function rig(phase = 5, o = {}, all = false) {
  const s = new Sim(F, P); s.started = true; s.act.setCarm(0, 0); __sim.sim = s;
  if (phase >= 2) D.goPhase1(); if (phase >= 3) { D.goDesc(); D.setRotation(); } if (phase >= 4) D.goArch(); if (phase >= 5) { D.goCross(); D.alignAt(); s.act.setCarm(-30, -30); D.press(); }
  const S0 = SENSOR.wheel | SENSOR.slide | SENSOR.micro | SENSOR.lock, h = new VirtualHandle({ sensors: all ? 63 : S0, ...o }), c = new HandleController(s), r = new LineReader(x => c.feed(x));
  const step = (sec, each) => { for (let i = 0; i < Math.round(sec * 30); i++) { each && each(); for (let k = 0; k < 3; k++) r.push(h.line(dt / 3)); c.tick(dt); s.update(dt); } };
  const turnTo = (t, rate = 0.3) => { let g = 0; const dir = Math.sign(t - h.turns); while (Math.abs(h.turns - t) > 1e-6 && g++ < 9000) { const b = h.turns; step(dt, () => h.turn(dir * Math.min(rate * dt, Math.abs(t - h.turns)))); if (h.turns === b) break; } };
  step(0.2); return { s, h, c, r, step, turnTo };
}
console.log('== protocol ==');
{ const o = { seq: 7, ms: 1234, wheel: -4096, micro: 3, slide: 600, buttons: 1, roll: -9000, adv: 12, twist: 5, sensors: 63 }, l = encode(o); ok(JSON.stringify(decode(l)) === JSON.stringify(o), 'a line survives the round trip'); ok(decode(l.replace('600', '601')) === null, 'a damaged line is refused');
  const got = [], r = new LineReader(x => got.push(x)); r.push(l.slice(0, 9)); r.push(l.slice(9) + 'junk\n' + l); ok(got.length === 2 && r.bad === 1, 'lines cut in two are joined, junk is skipped'); }
console.log('== deployment ==');
{ const { s, h, step, turnTo } = rig(); turnTo(5); step(0.5); ok(h.turns === 4 && s.dev.locked && s.phase === 6, 'the wheel stops at the click and the simulator locks at 80%'); ok((s.flags.recapAttempts || 0) === 0, 'no re-sheath counted on the way');
  D.secondView(); D.prep(); h.press(1); step(0.2); h.press(0); ok(!s.dev.locked && s.phase === 7, 'the lock button unlocks'); turnTo(5); step(3); ok(s.dev.released && s.phase === 8, 'the wheel releases the valve'); ok(s.flags.nosecWheelTry === 0, 'the end of the wheel is not counted as a mistake'); }
{ const { s, h, step, turnTo } = rig(5, { noise: 0.02 }); turnTo(3); step(5); turnTo(5); step(10); ok((s.flags.recapAttempts || 0) === 0 && s.dev.locked, 'hand tremor of 7 degrees for 15 s counts no re-sheath and keeps the lock'); }
{ const { s, step } = rig(5, { noise: 0.003 }); step(10); ok(s.dev.f === 0 && !s.flags.deployStarts, 'sensor noise at rest does not start a deployment'); }
{ const { s, h, step, turnTo } = rig(); turnTo(4); step(0.3); turnTo(0); step(1); ok(s.dev.f <= 0.02 && s.flags.recapAttempts === 1 && s.dev.gap > 0, 'a full re-sheath counts once and leaves the gap');
  step(1.5, () => { h.micro += 0.04; }); ok(s.dev.gap === 0, 'the MICRO wheel closes the gap'); turnTo(4); step(0.3); ok(s.dev.locked, 'and the valve can be deployed again'); }
{ const { s, h, step, turnTo } = rig(5, { slip: 0.03 }); turnTo(4); step(1); ok(s.dev.f > 0.76, `with 3% slip the screen shows ${(s.dev.f * 100).toFixed(0)}% at the click`); D.secondView(); D.prep(); h.press(1); step(1.5); h.press(0); ok(!s.dev.locked && s.phase === 7, 'pressing the lock button corrects the slip and unlocks'); turnTo(5); step(3); ok(s.dev.released, 'and the valve still releases'); }
{ const { s, h, c, step, turnTo } = rig(5, { sensors: SENSOR.wheel }); turnTo(4); D.secondView(); h.unlocked = true; turnTo(5); step(3); ok(s.dev.released && c.inferredUnlocks === 1, 'a missed button press is worked out from the wheel passing the click'); }
console.log('== mismatch ==');
{ const { s, h, c, step, turnTo } = rig(2); turnTo(2); step(1); ok(s.dev.f === 0 && s.flags.wheelWrong === 1, 'turning in the wrong step counts one mistake, not one per reading'); ok(/back to 0%/.test(c.advice()), 'the screen says how to match: ' + c.advice()); turnTo(0); step(0.3); ok(c.advice() === '', 'turning back clears it'); }
{ const { s, h, c, step, turnTo } = rig(); turnTo(4); s.reset(true); step(0.5); ok(s.dev.f === 0 && !c.wheelOn, 'after Restart the wheel is ignored'); turnTo(0); step(0.3); ok(c.wheelOn && s.dev.f === 0, 'until it is back at closed'); }
{ const { s, h, c, step, turnTo } = rig(5); turnTo(2); const f = s.dev.f; for (let i = 0; i < 30; i++) { c.tick(dt); s.update(dt); } h.turns = 3; ok(c.advice().startsWith('No signal'), 'a lost link is reported'); step(1); ok(Math.abs(s.dev.f - f) < 0.02 && !c.wheelOn, 'the valve does not jump when the link comes back'); }
{ const { s, h, step } = rig(8 - 3); step(0.5, () => { h.slideMm = Math.min(60, h.slideMm + 5); }); step(3); ok(s.dev.macro === 0 && s.flags.macroWrong === 1, 'the macro slide before release counts one mistake'); }
console.log('== shaft ==');
{ const { s, h, step } = rig(1, {}, true); const a = s.dev.s; step(2, () => { h.adv += 1; }); ok(Math.abs(s.dev.s - a - 60) < 1.5, `60 mm at the groin moves the capsule ${(s.dev.s - a).toFixed(1)} mm`); step(1); const b = s.dev.s; step(1); ok(s.dev.s === b, 'and it stops when the hand stops'); }
{ const { s, h, step } = rig(3, { twist: 0 }, true); const a = s.dev.roll; step(1, () => { h.roll += 1; }); ok(Math.abs(s.dev.roll - a) > 5, `with the base unit connected, turning the handle still turns the valve: ${(s.dev.roll - a).toFixed(1)} deg`); }
{ const { s, h, step } = rig(2, {}, true); D.goDesc(); step(0.2); const a = s.dev.roll; step(2, () => { h.roll += 0.75; }); step(0.2); ok(Math.abs(s.dev.roll - a - 45) < 1.5, `a 45 degree turn of the handle turns the valve ${(s.dev.roll - a).toFixed(1)}`); }
console.log('== whole case ==');
{ const { s, h, step, turnTo } = rig(5, { noise: 0.001 }); turnTo(4, 0.25); step(0.5); D.secondView(); D.prep(); h.press(1); step(0.3); h.press(0); turnTo(5, 0.2); step(3); s.act.toggleHold && !s.wire.hold && s.act.toggleHold(); D.tabs(); D.up(3); s.act.flexSet(0.15); D.withdrawOpen(); step(1.2, () => { h.slideMm = Math.min(60, h.slideMm + 2); }); step(4); ok(s.dev.macro === 1, 'the macro slide closes the nosecone'); D.phase8(); D.phase9(); ok(s.finished, 'the case finishes with a score'); ok(!s.flags.wheelWrong && !s.flags.macroWrong && !s.flags.major80, 'with no handle mistakes'); }
console.log('== the door used by the interface ==');
{ const mem = {}, s = new Sim(F, P); s.started = true; const h = createHandle(s, { store: { get: (k, d) => mem[k] ?? d, set: (k, v) => { mem[k] = v; } } }); ok(h.status.state === 'off' && h.live === null, 'starts off'); await h.connect('test'); h.step(dt); h.step(dt); ok(h.status.state === 'live' && h.live.wheel === 0, 'the test handle goes live');
  const go = (t) => { h.test.unlocked = true; h.test.turns = t; h.idle(dt); }, M = (id) => h.calibrate.mark(id); go(0.5); M('wheel0'); go(3.9); M('wheelLock'); go(4.7); ok(M('wheelFull').ok && Math.abs(h.live.wheel - 1) < 1e-3, 'three wheel marks calibrate it'); go(3.9); ok(Math.abs(h.live.wheel - 0.8) < 1e-3, 'the click reads 80% wherever it really is'); go(1); M('wheel0'); M('wheelLock'); ok(!M('wheelFull').ok, 'marks that do not fit are refused');
  M('slideOpen'); h.test.slideMm = 42; h.idle(dt); ok(M('slideClosed').done && h.live.slide === 1, 'two slide marks calibrate it'); ok(mem.handleCal.slideClosed === 420, 'and it is remembered'); await h.disconnect(); ok(h.status.state === 'off', 'disconnects'); }
console.log(`handle: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
