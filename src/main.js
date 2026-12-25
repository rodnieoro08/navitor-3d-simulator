import * as THREE from 'three';
import { buildFrame, buildPaths } from './anatomy.js';
import { buildScene } from './scene.js';
import { Device, PARTS } from './device.js';
import { Sim } from './sim.js';
import { Views } from './view.js';
import { UI } from './ui.js';
import { store } from './dom.js';
import { createHandle } from './handle/index.js';
import { HandleUI } from './handle-ui.js';
import { Recorder } from './session.js';
import { Bench } from './bench.js';
import { Hub } from './hub.js';

const $ = (s) => document.querySelector(s), root = $('#app'), errors = []; addEventListener('error', e => errors.push(String(e.message)));
const F = buildFrame(), P = buildPaths(F), world = buildScene(F, P); world.F = F; world.P = P;
const sim = new Sim(F, P), device = new Device(world.scene, world.reg, F, P); let views; try { views = new Views(sim, world, device, { stage: $('#stage'), gl: $('#gl'), ov: $('#ov'), grab: $('#grab') }); } catch (e) { $('#title').classList.add('dead'); $('.tcard').innerHTML = '<h1>This browser cannot show the 3D images</h1><p class="lead">The trainer needs WebGL 2. Try the latest Safari, Chrome, Edge or Firefox, and check that hardware acceleration is switched on.</p>'; throw e; }
const bench = new Bench(views);
views.showInset = store.get('inset', true); if (!views.floatOK) { views.main = 'td'; }
$('#gl').addEventListener('webglcontextlost', (e) => { e.preventDefault(); ui.toast('The graphics were reset. If the image stays black, reload the page.', true); });

let paused = false, last = performance.now(), acc = 0, clock = 0, uiT = 0, slow = 0, quick = 0; const maxQ = views.quality; const manual = /[?&]test\b/.test(location.search);
const PATIENTS = [sim.cfg.seed, 1, 2, 3, 4, 5, 6, 7];
const recorder = new Recorder(sim);
const app = {
  recorder, patients: PATIENTS, patient: 0, from: 1,   // from: the step at which the case was started
  pause(p) { paused = p; }, highlight(id) { (root.dataset.screen === 'case' ? device : bench.dev).setHighlight(id); },
  // the first case is always the same patient; each new case after that moves on to the next of eight tested ones (the menu's Restart keeps the patient)
  restart(next = false) { if (next) app.patient = (app.patient + 1) % PATIENTS.length; app.from = 1; sim.cfg.seed = PATIENTS[app.patient]; ui.demo.on = false; sim.reset(true); if (next) sim.say('A new patient. The rotation and the arch are a little different.', 5); sim.started = true; views.zoom = 1; views.follow(); views.updateTarget(true); ui.applySettings(); ui.setTab('shaft'); screen('case'); },
  // from a later step the steps before it are done by the simulator, and only the rest is scored
  start(mode, from = 1) { ui.setMode(mode); app.restart(); app.open(from); }, open(from) { if (from > 1 && sim.act.startAt(from)) { app.from = from; ui.key = ''; ui.refresh(); } },
  again() { const from = app.from; app.restart(true); app.open(from); },   // the same steps in the next patient
  home() { ui.demo.stop(); screen('title'); }, resume() { screen('case'); },   // the case waits while the home screen is open
  openBench() { bench.title = false; bench.spin = true; bench.zoom = 1; bench.setOpen(1.35); benchPanel(); screen('bench'); },
};
const ui = new UI(sim, views, app), handle = createHandle(sim, { store, onMove: () => ui.demo.stop() }); ui.hw = new HandleUI(ui, handle); ui.hub = new Hub(ui, app, bench);
function screen(s) { const was = root.dataset.screen; root.dataset.screen = s; bench.title = s === 'title'; views.off = s !== 'case'; if (s !== 'bench' && was === 'bench') { $('#guide').hidden = false; $('#foot2').hidden = false; $('#benchFoot').hidden = true; ui.key = ''; } views.size(); $('#partCard').hidden = true; app.highlight(null); device.setHighlight(null); if (s === 'title') { bench.spin = true; bench.zoom = 1; bench.pitch = 0.16; ui.hub.show(); } ui.refresh(); if (s === 'case') $('#gNow').focus?.(); }

// ---------------------------------------------------------------- the valve on its own
let benchBack = 'title';
function benchPanel() {
  benchBack = root.dataset.screen === 'case' ? 'case' : 'title'; $('#guide').hidden = true; $('#foot2').hidden = true; $('#benchFoot').hidden = false; $('#bClose').textContent = benchBack === 'case' ? 'Back to the case' : 'Done'; const d = $('#dock');
  d.innerHTML = `<p class="now" style="min-height:0">Navitor Vision, 27 mm</p><p class="why" style="margin:0">Drag to turn it. Pinch or scroll to zoom.</p><div class="lab"><span>Capsule</span><span id="bTxt"></span></div><div class="sl"><input type="range" id="bOpen" min="0" max="135" value="135" aria-label="How far the capsule is pulled back"></div><div class="row tight"><button type="button" id="bIn">Closed</button><button type="button" id="b80">80%</button><button type="button" id="bOut">Released</button></div><div class="lab"><span>Look at it from</span></div><div class="row tight"><button type="button" data-p="0.16">The side</button><button type="button" data-p="1.3">Above</button><button type="button" data-p="-1.3">Below</button></div><div class="lab"><span>What is each part for?</span></div><div class="parts"></div>`;
  const s = $('#bOpen'), set = (v) => { s.value = v; bench.setOpen(v / 100); $('#bTxt').textContent = v >= 100 ? 'released' : v <= 0 ? 'closed' : `${v}% back`; }; s.oninput = () => set(+s.value); $('#bIn').onclick = () => set(0); $('#b80').onclick = () => set(80); $('#bOut').onclick = () => set(135); set(135);
  d.querySelectorAll('[data-p]').forEach(b => { b.onclick = () => { bench.pitch = +b.dataset.p; bench.spin = false; }; }); const box = d.querySelector('.parts'); let cur = null; bench.pickPart = (id) => { cur = cur === id ? null : id; box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.id === cur)); ui.showPart(cur); const c = $('#partCard'); bench.pad = cur && !c.hidden && $('#stage').clientWidth < 760 ? c.offsetHeight + 8 : 0; };
  for (const id in PARTS) { const b = document.createElement('button'); b.type = 'button'; b.dataset.id = id; b.textContent = PARTS[id].name; b.onclick = () => { if (['capsule', 'capsuleMarker', 'innerMarker', 'innerShaft', 'nosecone', 'outerShaft', 'sheath'].includes(id) && bench.open > 1) set(80); bench.pickPart(id); }; box.appendChild(b); } $('#bClose').onclick = () => { ui.showPart(null); bench.pad = 0; screen(benchBack); };
}
{ const g = $('#grab'), pts = new Map(); let moved = 0, pinch = 0; const on = () => root.dataset.screen === 'bench'; // drag, pinch and tap on the valve
  g.addEventListener('pointerdown', e => { if (on()) { pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; } }); g.addEventListener('pointermove', e => { const p = pts.get(e.pointerId); if (!p || !on()) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (pts.size === 2) { const [a, b] = [...pts.values()], q = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) bench.zoom = Math.min(4, Math.max(0.6, bench.zoom * q / pinch)); pinch = q; } else bench.drag(dx, dy); });
  const up = (e) => { if (!pts.delete(e.pointerId) || !on() || moved > 6) return; const r = g.getBoundingClientRect(), id = bench.pick((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1); if (id) bench.pickPart(id); }; g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up); g.addEventListener('wheel', e => { if (on()) { e.preventDefault(); bench.zoom = Math.min(4, Math.max(0.6, bench.zoom * Math.exp(-e.deltaY * 0.0012))); } }, { passive: false }); }

// ---------------------------------------------------------------- loop
const STEP = 1 / 30;
function simStep() { ui.hw.tick(STEP, true); if (ui.demo.on) ui.demo.tick(STEP); sim.update(STEP); recorder.sample(STEP); }
function tick(dt) { const playing = root.dataset.screen === 'case' && !paused; acc += dt; while (acc >= STEP) { if (playing) simStep(); else ui.hw.tick(STEP, false); acc -= STEP; } clock += dt; }
function draw(dt) { if (root.dataset.screen === 'case') { device.update(sim, paused ? 0 : dt); views.render(dt, clock); } else { views.size(); bench.render(dt, clock); } }
function frame(now) {
  const real = (now - last) / 1000, dt = Math.min(0.25, real); last = now; tick(dt); draw(dt); uiT += dt; if (uiT > 0.055) { uiT = 0; ui.refresh(); }
  // keep it smooth: lower the resolution a step when frames take too long, raise it again when there is plenty of room
  if (real < 0.5) { slow = real > 0.030 ? slow + 1 : Math.max(0, slow - 1); quick = real < 0.0135 ? quick + 1 : 0; if (slow > 28 && views.quality > 0.8) { views.quality = Math.max(0.75, views.quality * 0.82); slow = 0; quick = 0; } else if (quick > 420 && views.quality < maxQ) { views.quality = Math.min(maxQ, views.quality * 1.12); quick = 0; } }
  requestAnimationFrame(frame);
}
const ack = $('#ack'), sync = () => { for (const b of document.querySelectorAll('#startBtn,#soloBtn,#hubSteps button')) b.disabled = !ack.checked; }; ack.checked = store.get('ack', false); sync(); ack.addEventListener('change', () => { store.set('ack', ack.checked); sync(); });
$('#startBtn').onclick = () => { if (ack.checked) app.start('guided'); }; $('#soloBtn').onclick = () => { if (ack.checked) app.start('solo'); }; $('#exploreBtn').onclick = () => app.openBench();
bench.setOpen(1.35); bench.show = 1.35; screen('title'); if (!manual) requestAnimationFrame(frame);

// ---------------------------------------------------------------- newer build on the server?
const myBuild = (document.querySelector('meta[name=navitor-build]') || {}).content;
async function checkBuild() { if (!/^https?:/.test(location.protocol) || !myBuild) return; try { const r = await fetch(location.pathname + '?v=' + Date.now(), { cache: 'no-store' }), m = /<meta name="navitor-build" content="([^"]+)"/.exec(await r.text()); if (m && m[1] !== myBuild) { $('#updBanner').hidden = false; window.__latestBuild = m[1]; } } catch { /* offline */ } }
$('#updReload').addEventListener('click', () => { location.replace(location.pathname + '?v=' + (window.__latestBuild || Date.now())); }); document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBuild(); }); setTimeout(checkBuild, 1500); window.__checkBuild = checkBuild;

// ---------------------------------------------------------------- hook for the tests (open the page with ?test: no animation loop, the test steps the clock)
window.__sim = { handle, recorder, sim, views, ui, world, device, bench, app, THREE, errors, get state() { return sim.snapshot(); }, step(sec) { for (let i = 0; i < Math.round(sec * 30); i++) { if (paused || root.dataset.screen !== 'case') ui.hw.tick(STEP, false); else simStep(); } clock += sec; ui.refresh(); }, draw(snap = true) { if (snap) views.updateTarget(true); for (let i = 0; i < 2; i++) draw(0.03); ui.refresh(); } };
