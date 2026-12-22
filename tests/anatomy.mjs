// Anatomy and device geometry: every catheter stays inside its vessel, the frame matches the published lattice, and the marker pattern follows the anatomy.
import * as THREE from 'three';
import { buildFrame, buildPaths, DEVICE_R, sinusProfile } from '../src/anatomy.js';
import { buildScene, Registry } from '../src/scene.js';
import { Device, DEV } from '../src/device.js';
import { Sim } from '../src/sim.js';
import * as PH from '../src/physics.js';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const F = buildFrame(), P = buildPaths(F), { path, lm, lumen, left } = P, W = buildScene(F, P);
console.log('== everything stays inside its vessel ==');
{ let w = 9; for (let s = lm.cfa; s < lm.ann + 70; s++) { let m = 1e9; for (let az = 0; az < 360; az += 15) m = Math.min(m, lumen.rAt(s, az)); w = Math.min(w, m - (s < lm.ann - 60 ? lumen.off(s) : 0) - DEVICE_R); } ok(w > 0.3, `delivery system: at least ${w.toFixed(2)} mm to the wall from the groin to the ventricle`); }
{ let w = 9, gap = 9; const cp = P.pigtail; for (let t = 0; t <= cp.length; t += 2) { const q = cp.pos(t), a = path.nearest(q); let best = -9; for (let ds = -6; ds <= 6; ds++) { const s = a + ds; if (s < lm.bif - 10 || s > lm.ann) continue; const v = q.clone().sub(lumen.centre(s)), tn = path.tan(s); v.addScaledVector(tn, -v.dot(tn)); const az = Math.atan2(v.dot(path.e2(s)), v.dot(path.e1(s))) * 180 / Math.PI; best = Math.max(best, lumen.rAt(s, az) - v.length() - 0.85); } const l = left.nearest(q); best = Math.max(best, left.radius(l) - left.pos(l).distanceTo(q) - 0.85); w = Math.min(w, best); if (a > lm.bif + 45 && a < lm.ann - 30) gap = Math.min(gap, path.pos(a).distanceTo(q) - 0.85 - DEVICE_R); } ok(w > 0.2, `pigtail: at least ${w.toFixed(2)} mm to the wall`); ok(gap > 0.2, `pigtail and delivery system never overlap (${gap.toFixed(2)} mm apart)`); }
{ // both punctures: outside the body first, through the front wall at the level of the femoral head, and inside the vessel from there on
  const enter = (cp, end, ves, r, step = 1) => { let t = end; while (t > 0) { const q = cp.pos(t), k = ves.nearest(q); if (ves.radius(k) - ves.pos(k).distanceTo(q) - r < 0) break; t -= step; } return t; };
  const e = enter(P.lead, P.lead.length - 6, P.rightHeart, 0.7), y = P.lead.pos(e).y; ok(y < -455 && y > -530, `pacing lead: enters the femoral vein at the groin (y ${y.toFixed(0)} mm, femoral head at -492) and stays inside all the way to the right ventricle`);
  const a = enter(path, lm.bif - 4, P.femoral, DEVICE_R), z = path.pos(a), n = P.femoral.nearest(z); ok(a > lm.cfa && a < lm.cfa + 45, `delivery system: fully inside the femoral artery ${(a - lm.cfa).toFixed(0)} mm after the skin, and inside it up to the aorta`); ok(path.pos(a - 12).z > P.femoral.pos(P.femoral.nearest(path.pos(a - 12))).z + 1, 'it comes in through the front wall'); void n; }
{ const hits = P.plaque.filter(p => p.q.distanceTo(path.pos(p.s)) - p.r < DEVICE_R - 0.05); ok(hits.length === 0, 'calcium sits in the wall and never overlaps the device'); }

const scene = new THREE.Scene(), dev = new Device(scene, new Registry(), F, P), sim = new Sim(F, P); sim.reset(true); sim.started = true;
console.log('== the frame ==');
ok(dev.cellCount === 36 && DEV.cells === 9, '36 cells in four rows of nine'); ok(dev.diagonals === 90, '90 struts');
ok(DEV.tabAz.every((a, i) => a === DEV.commAz[i]) && DEV.commAz.every((a, i) => a === Object.values(F.commAz)[i]), 'tabs in line with the commissure posts; roll 0 = posts on the native commissures'); ok(DEV.markerD === 1.5 && DEV.markerU === 3, 'Vision markers 1.5 mm across, 3 mm above the inflow edge');
const at = (o) => { o(); for (let i = 0; i < 2; i++) dev.update(sim, 0.03); };
for (let i = 0; i < 4; i++) sim.act.skipPhase(); sim.press = 0.5; sim.wtens = 0.3;
for (const f of [0, 0.2, 0.45, 0.7]) { let g = 0; sim.input = { deploy: 1 }; while (sim.dev.f < f && g++ < 4000) sim.update(1 / 30); sim.input = {}; at(() => { }); const m = dev.capsuleMargin(); ok(m > 0.02, `${Math.round(sim.dev.f * 100)}% deployed: the covered part of the frame stays inside the capsule (${m.toFixed(2)} mm to spare)`); }
{ let g = 0; sim.input = { deploy: 1 }; while (!sim.dev.locked && g++ < 4000) sim.update(1 / 30); sim.input = {}; sim.act.unlock(); sim.input = { deploy: 1 }; while (!sim.dev.released && g++ < 9000) sim.update(1 / 30); sim.input = {}; for (let i = 0; i < 90; i++) sim.update(1 / 30); at(() => { });
  const C = new THREE.Vector3(), q = new THREE.Vector3(); let out = 0; for (let u = 0; u <= 48; u += 1) { const z = u - sim.dev.h; for (let a = 0; a < 360; a += 20) { dev.vp(u, a, q); const v = q.clone().addScaledVector(F.n, -sim.rootDelta); const ax = v.dot(F.n), rr = v.addScaledVector(F.n, -ax).length(); const [b, l] = z > 0 ? sinusProfile(Math.min(z, 46)) : [12, 0]; void l; if (z > 0 && z < 46 && rr > b + 0.9) out++; } } void C; ok(out === 0, 'released frame is held by the annulus and the aorta, never outside the wall');
  const tab = dev.vp(48, dev.rollNow, new THREE.Vector3()), inflow = dev.vp(0, dev.rollNow, new THREE.Vector3()); ok(Math.abs(tab.distanceTo(inflow) - 48) < 2.5, `released frame is 48 mm tall (${tab.distanceTo(inflow).toFixed(1)} mm from inflow to crown)`); }
console.log('== marker pattern ==');
{ const s = new Sim(F, P); s.reset(true); s.started = true; s.act.skipPhase(); s.dev.s = lm.check; s.dev.roll = 0; s.dev.drift = 0; const p = s.markerPattern(), inner = p.filter(a => Math.abs(a) < 90).length; ok(inner === 2, `aligned posts at the annulus mean 2 markers on the inner curve and 1 on the outer in the descending aorta (${p.map(a => a.toFixed(0) + '°').join(', ')} from the inner curve)`);
  const w = s.markerPattern(60); ok(w.filter(a => Math.abs(a) < 90).length === 1, 'turned by 60° the pattern is the wrong one: 1 inner, 2 outer'); ok(Math.abs(path.pos(lm.level).y) < 1, 'the check level in the descending aorta is the height of the annulus'); }
ok(PH.countBySource()['IFU'] >= 9, 'device figures come from the IFU and public sources');
console.log(`anatomy: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
