// Everything the trainee sees of the real handle: connecting it, checking it, setting its end points, the "match the screen" prompt, and what happens when it goes
// quiet. The handle itself is src/handle/, reached only through createHandle().
import { store, el, set, tog, $, $$ } from './dom.js';
import { Sight } from './camera-ui.js';

const PARTS = [['wheel', 'Deployment wheel', 'Turn it a little each way', 0.05], ['lock', 'Lock button', 'Press it once', 1], ['slide', 'Macro slide', 'Press both buttons and slide it', 0.15], ['micro', 'MICRO wheel', 'Turn it a little', 0.15], ['roll', 'Handle rotation', 'Twist the whole handle', 8], ['advance', 'Push and pull', 'Move the handle in and out', 4]];
const KIND = { usb: 'USB', bluetooth: 'Bluetooth', camera: 'camera' }, COUNT = { 2: 'Two', 3: 'Three', 5: 'Five' };
const how = (st) => (!st.kind ? '' : st.kind === 'test' ? 'as a practice handle' : 'by ' + [st.kind, st.kind === 'camera' && st.board].filter(Boolean).map(k => KIND[k]).join(' and '));   // a camera and a sensor board can be connected at the same time
export const drawing = (id) => `<svg class="hdraw" viewBox="0 0 640 128" role="img" aria-label="The handle. A part lights up when its sensor sees it move."><defs><linearGradient id="hs-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdfefe"/><stop offset=".5" stop-color="#e2e7ee"/><stop offset="1" stop-color="#a9b4c3"/></linearGradient></defs>
  <g data-p="advance"><path d="M2 64C2 44 14 38 34 34L150 22C190 17 210 12 230 12L340 24H480V104H340L230 116C210 116 190 111 150 106L34 94C14 90 2 84 2 64Z" fill="url(#hs-${id})"/></g><rect x="22" y="48" width="138" height="32" rx="16" fill="#c4ccd7"/><rect x="29" y="55" width="124" height="18" rx="5" fill="#fff"/><path data-i d="M0 50l6 -8h-12zM-2 50h4v28h-4z" fill="#1c5fc4"/>
  <g data-p="lock"><circle cx="184" cy="64" r="15" fill="#fff" stroke="#9aa6b6" stroke-width="2"/></g><g data-p="wheel"><rect x="228" y="4" width="78" height="120" rx="12" fill="#2f6fcb"/><g data-ribs stroke="#143264" stroke-width="5"></g></g>
  <g data-rear><g data-p="slide"><path d="M490 30C520 6 574 8 592 40C600 56 600 72 592 88C574 120 520 122 490 98Z" fill="url(#hs-${id})"/><rect x="502" y="8" width="42" height="17" rx="8.500" fill="#3f86e6"/><rect x="502" y="103" width="42" height="17" rx="8.500" fill="#3f86e6"/></g><g data-p="micro"><rect x="550" y="36" width="22" height="56" rx="7" fill="#39424f"/></g></g>
  <g data-p="roll" fill="none" stroke="#3d4a5c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M392 84a24 24 0 1 1 26 0m2 -11l-2 11 11 2"/></g></svg>`;

// the drawing follows the handle: the marker in the window, the ribs of the wheel, the macro slide, and a glow on whatever is being moved
export function moveDrawing(svg, L, moving) {
  const g = $('[data-ribs]', svg); if (!g.firstChild) g.innerHTML = Array.from({ length: 12 }, () => '<path/>').join(''); const wheel = L && L.wheel !== null ? L.wheel : 0;
  set($('[data-i]', svg), 'transform', `translate(${(29 + 124 * wheel).toFixed(1)} 0)`); $$('path', g).forEach((r, i) => { const a = ((i * 30 + wheel * 1200) % 360) - 90, vis = a > -84 && a < 84; set(r, 'd', vis ? `M232 ${(64 + 56 * Math.sin(a / 57.3)).toFixed(1)}H302` : ''); });
  set($('[data-rear]', svg), 'transform', `translate(${((L && L.slide || 0) * 34).toFixed(1)} 0)`); for (const [k] of PARTS) tog($(`[data-p=${k}]`, svg), 'mv', moving.includes(k));
}

export class HandleUI {
  constructor(ui, handle) {
    this.ui = ui; this.h = handle; this.fit = {}; this.using = false; this.quiet = 0; this.held = null; this.seen = {}; this.base = null; this.cal = 0; this.msg = ''; this.busy = false;
    this.match = el('div', 'hmatch', '<div class="t"><i></i><b></b></div><div class="k"><span><i></i>screen</span><span><b></b>real wheel</span></div>'); this.match.hidden = true; $('#gProg').after(this.match);
    this.sight = new Sight(handle); this.eye = el('div', 'heye', '<div class="lab"><span>What the camera reads</span><span></span></div><canvas></canvas>'); this.eye.hidden = true; this.match.after(this.eye);
    this.pad = this.practicePad(); this.pad.hidden = true; $('#foot2').before(this.pad); $('#btnHandle').onclick = () => this.setup(); $('#handleBtn').onclick = () => this.setup();
  }
  on(k) { return this.using && (!!this.fit[k] || k === 'lock' && !!this.h.camera); }   // this control is worked on the handle, so its button is not needed. The camera sees that the lock was pressed when the marker moves on
  get key() { return this.using ? PARTS.map(p => +!!this.fit[p[0]]).join('') : ''; }
  get input() { return !this.using ? 'screen' : this.h.status.kind === 'test' ? 'practice handle' : 'handle'; }
  calibrated() { const k = this.h.status.kind, c = store.get('handleCal', {}); return k === 'test' || (k === 'camera' || !this.fit.wheel || c.wheelLock != null) && (!this.fit.slide || c.slideClosed != null); }   // the camera knows the wheel from photographs, but the slide has to be shown

  // ---------------------------------------------------------------- the clock. Called in place of the adapter, once per simulation step
  tick(dt, playing) {
    const h = this.h; const demo = this.ui.demo.on; if (this.h.test) this.drivePad(dt, playing && !demo);
    if (playing && !demo) { if (this.wasDemo) h.ctl.clear(); h.step(dt); } else h.idle(dt);                       // "Show me" moves the screen, not the handle: the two are matched again afterwards
    if (playing && demo) { const L = h.live; if (!this.wasDemo) this.demoAt = L; else if (L && this.demoAt && this.moved(this.demoAt, L).length) this.ui.demo.stop(); } this.wasDemo = playing && demo;
    const L = h.live, st = h.status.state; if (st === 'live' && L) { this.quiet = 0; this.using = true; this.two = !!this.h.camera && !!h.status.board; for (const p of PARTS) this.fit[p[0]] = L[p[0]] !== null; } else if (this.using) this.quiet += dt;
  }
  recent(L) { const was = this.last; this.last = L; return was ? PARTS.filter(([k, , , by]) => L[k] !== null && was[k] !== null && (k === 'lock' ? L[k] : Math.abs(L[k] - was[k]) > by / 60)).map(p => p[0]) : []; }   // what has moved since the last look
  moved(a, b) { return PARTS.filter(([k, , , by]) => a[k] !== null && b[k] !== null && (k === 'lock' ? b[k] && !a[k] : Math.abs(b[k] - a[k]) >= by)).map(p => p[0]); }

  // ---------------------------------------------------------------- the instruction in the words of the handle
  advice() { return this.using && this.ui.sim.started && !this.ui.sim.finished && !this.ui.demo.on && this.quiet < 0.5 ? this.h.status.advice : ''; }
  words(t) {
    if (this.on('wheel')) t = t.replace(' Or hold Deploy.', '').replace('Keep holding Re-sheath until', 'Keep turning the wheel back until').replace('Hold Re-sheath until', 'Turn the wheel back until');
    if (this.on('micro')) t = t.replace('Hold the MICRO wheel to close', 'Turn the MICRO wheel with the arrow to close'); if (this.on('slide')) t = t.replace('Hold the macro slide to close', 'Press both macro slide buttons and pull back to close');
    if (this.on('lock')) t = t.replace('Press the lock button.', this.h.camera ? 'Press the lock button on the handle, then turn the wheel on.' : 'Press the lock button on the handle.'); if (this.on('roll')) t = t.replace('Turn the system until', 'Turn the handle until').replace(/^Turn until/, 'Turn the handle until');
    if (this.on('advance')) t = t.replace('Hold Advance', 'Push the handle forward').replace('Hold Pull back', 'Pull the handle back').replace(/eep holding/, 'eep going'); return t;
  }

  // ---------------------------------------------------------------- about 15 times a second
  refresh() {
    const S = this.ui.sim, st = this.h.status, screen = this.ui.root.dataset.screen, chip = $('#btnHandle'), quiet = this.quiet > 0.5;
    set(chip, 'hid', !this.using || screen !== 'case'); tog(chip, 'lost', quiet); set($('span', chip), 'text', quiet ? st.quiet === 'camera' ? 'Not in sight' : 'No signal' : st.kind === 'test' ? 'Practice handle' : st.kind === 'camera' && !st.board ? 'Camera' : 'Handle'); set($('#handleBtn span'), 'text', this.using ? `Handle connected ${how(st)}` : 'Use the real handle'); tog($('#handleBtn'), 'ready', this.using && !quiet);
    const a = this.advice(), L = this.h.live, wheel = !!a && a.startsWith('Turn the real wheel') && L; set(this.match, 'hid', !wheel); if (wheel) { set($('.t i', this.match), '$left', (S.dev.f * 100).toFixed(1) + '%'); set($('.t b', this.match), '$left', (L.wheel * 100).toFixed(1) + '%'); }
    const eye = !!this.h.camera && this.using && screen === 'case'; set(this.eye, 'hid', !eye); if (eye && $('#modal').hidden) { set($('.lab span:last-child', this.eye), 'text', L ? Math.round(L.wheel * 100) + '%' : st.quiet === 'board' ? 'waiting' : 'not in sight'); this.sight.strip($('canvas', this.eye), 30); }
    set(this.pad, 'hid', !this.h.test); if (this.h.test) { const home = this.sheet && this.sheet.isConnected && !$('#modal').hidden ? $('[data-pad]', this.sheet) : null; if (home ? this.pad.parentNode !== home : this.pad.parentNode !== $('#panel')) { this.held = null; if (home) home.append(this.pad); else $('#foot2').before(this.pad); } }
    if (this.quiet > 1 && screen === 'case' && S.started && !S.finished && $('#modal').hidden) this.lost();
    if (this.sheet && this.sheet.isConnected && !$('#modal').hidden && this.live) { this.live(); if (document.activeElement === document.body) this.sheet.focus({ preventScroll: true }); }   // the button just pressed may have gone, and Escape must still work
  }

  // ---------------------------------------------------------------- the handle went quiet during a case
  lost() {
    this.ui.demo.stop(); const st = this.h.status, off = st.state === 'off', both = st.kind === 'camera' && !!st.board, all = off && this.two, kind = off ? this.kind : st.board, cam = !all && (off ? kind === 'camera' : st.quiet === 'camera'), out = off || st.gone;   // both: one of the two still works. all: both have ended
    const s = this.sheet = this.ui.openSheet(`<div class="shead"><h2>${all ? 'The camera and the base unit have stopped' : cam ? out ? 'The camera has stopped' : 'The camera cannot see the window' : `The ${both ? 'base unit' : 'handle'} has gone quiet`}</h2></div><p class="lead">The case is paused. ${all ? 'Check the cables.' : cam ? out ? 'Check the camera.' : 'Bring the window of the handle back into the picture, with nothing in front of it.' : both ? 'Check its cable.' : 'Check the cable or the battery.'} ${all ? 'Then connect both again.' : out ? 'Then connect it again.' : `The case carries on by itself when ${cam ? 'the camera sees it' : 'the signal is back'}.`}</p><p class="herr" data-err></p>
      <div class="btns">${out || cam ? `<button class="go" type="button" data-a="again">${cam ? 'Show it the window again' : 'Connect again'}</button>` : ''}<button type="button" data-a="screen">${both ? `Carry on without the ${cam ? 'camera' : 'base unit'}` : 'Carry on with the on-screen controls'}</button></div>`, true);
    this.live = () => { if (this.quiet === 0 && this.h.status.state === 'live') { this.live = null; this.ui.closeSheet(); } }; const again = $('[data-a=again]', s); if (again) again.onclick = () => { if (cam) this.sight.restart(); if (cam || all) this.setup(); else this.connect(kind, s); };
    $('[data-a=screen]', s).onclick = async () => { this.live = null; if (both) { this.quiet = 0; await this.h.disconnect(cam ? 'camera' : 'board'); this.ui.key = ''; } else await this.drop(); this.ui.closeSheet(); };   // the one that still works goes on
  }
  async drop() { this.using = this.two = false; this.quiet = 0; this.fit = {}; this.seen = {}; this.base = null; await this.h.disconnect(); this.ui.key = ''; }
  async connect(kind, s, o) {
    if (this.busy) return; this.busy = true; const err = $('[data-err]', s); err.textContent = kind === 'test' ? '' : kind === 'camera' ? 'Allow the camera if your browser asks. If the page loads again after that, press Camera once more.' : 'Choose the handle in the window that your browser opens.';
    try { this.seen = {}; this.base = null; this.cal = 0; this.backBoot = undefined; await this.h.connect(kind, o); this.kind = kind; if (kind === 'camera') { this.sight.restart(); store.set('cameraId', this.h.camera.id); } this.quiet = 0; err.textContent = ''; } catch (e) { err.textContent = e.message; } this.busy = false; this.live && this.live();
  }

  // ---------------------------------------------------------------- set-up: connect, check, set the end points, start position
  setup() {
    const ui = this.ui, can = this.h.can, inCase = ui.root.dataset.screen === 'case'; this.cal = 0; this.msg = ''; this.seen = {}; this.base = null; this.doCal = false; if (!$('#modal').hidden) ui.closeSheet();
    const s = this.sheet = ui.openSheet(`<div class="shead"><h2>The real handle</h2><button class="icon" data-x aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <section data-s="connect"><h3 data-h="Connect"></h3><p class="src" data-state></p><div class="btns" data-c><button type="button" data-k="usb">USB cable</button><button type="button" data-k="bluetooth">Bluetooth</button><button type="button" data-k="camera">Camera<small>a webcam or iPhone reads the window</small></button><button type="button" data-k="test">Practice handle<small>no hardware needed</small></button></div><div class="btns" data-d hidden><button type="button" data-add="camera">Add the camera<small>it reads the window of the handle</small></button><button type="button" data-add="usb">Add the base unit<small>by USB cable</small></button><button type="button" data-a="off">Disconnect</button></div><p class="herr" data-err role="status"></p><p class="src" data-no></p></section>
      ${this.sight.html}
      <div data-on hidden>${drawing('set')}<div data-pad></div>
      <section data-s="parts"><h3 data-h="Move each part once"></h3><ul class="hparts">${PARTS.map(([k, name, how]) => `<li data-k="${k}"><i>✓</i><div><b>${name}</b><span>${how}</span></div><em></em></li>`).join('')}</ul></section>
      <section data-s="cal"><h3 data-h="Set the end points"></h3><p class="src" data-calnote></p><div class="hcal" data-calbox><ol>${this.h.calibrate.steps.map(q => `<li>${q.text}</li>`).join('')}</ol><p class="herr" data-calerr role="status"></p><button class="go" type="button" data-a="mark">Done, it is there</button></div><div class="btns"><button type="button" data-a="recal">Set the end points</button><button type="button" data-a="reslide" hidden></button><button type="button" data-a="repush" hidden></button></div></section>
      <section><h3 data-h="Ready to start"></h3><ul class="hready"><li data-r="wheel"><i>✓</i>Turn the wheel back until it stops</li><li data-r="slide"><i>✓</i>Macro slide fully forward</li></ul><div class="btns"><button type="button" data-a="zero">The wheel is all the way back</button><button class="big" type="button" data-a="done"></button><button type="button" data-a="land" hidden>Go straight to landing the valve<small>the part that the camera can read</small></button></div></section></div>`);
    const q = (x) => $(x, s), no = []; this.sight.mount(s, id => this.connect('camera', s, { id })); if (!can.camera) q('[data-k=camera]').disabled = true; for (const k of ['usb', 'bluetooth']) if (!can[k]) { q(`[data-k=${k}]`).disabled = true; no.push(k === 'usb' ? 'USB' : 'Bluetooth'); } q('[data-no]').textContent = no.length ? `This browser cannot use ${no.join(' or ')}. Open the trainer in Chrome or Edge on a computer to connect the handle.` : ''; if (ui.phone.matches) q('[data-k=test]').hidden = true;
    $$('[data-c] button, [data-add]', s).forEach(b => { const k = b.dataset.k || b.dataset.add; b.onclick = () => this.connect(k, s, k === 'camera' ? { id: store.get('cameraId', null) } : undefined); }); const show = (from, to) => { this.doCal = true; this.cal = this.calFrom = from; this.calTo = to; this.msg = ''; this.live(); }; q('[data-a=off]').onclick = () => this.drop(); q('[data-a=recal]').onclick = () => show(0, this.h.camera ? 3 : 5); q('[data-a=reslide]').onclick = () => show(3, 5); q('[data-a=repush]').onclick = () => show(5, 7); q('[data-a=mark]').onclick = () => this.mark(); q('[data-a=zero]').onclick = () => { if (this.h.calibrate.zero()) this.backBoot = this.h.ctl.boot; this.live(); }; q('[data-a=done]').onclick = () => { ui.closeSheet(); }; q('[data-a=land]').onclick = () => { ui.closeSheet(); ui.app.start('guided', 5); };
    const pic = q('.hdraw'), steps = $$('.hcal li', s);
    this.live = () => {
      const st = this.h.status, L = this.h.live, cam = st.kind === 'camera', only = cam && !st.board, live = st.state === 'live' && !!L, off = st.state === 'off', practice = st.kind === 'test', gone = st.gone && st.quiet; this.sight.draw(); set(q('[data-s=parts]'), 'hid', only);
      set(q('[data-state]'), 'text', off ? 'Plug the base unit into this computer, or switch it on, then choose how to connect. With a camera nothing is fixed to the handle: it reads the marker in the deployment window.' : only ? `The camera is on.${can.usb ? ' It reads the deployment wheel. The base unit adds turning, pushing and pulling.' : ''}` : gone ? gone === 'camera' ? 'The base unit is connected. The camera has stopped: add it again.' : 'The camera is on. The base unit has gone: add it again.' : cam ? st.quiet === 'board' ? 'The camera is on. Waiting for the first signal from the base unit…' : `The camera is on, and the base unit is connected by ${KIND[st.board]}.` : live ? `Connected ${how(st)}.` : 'Connected. Waiting for the first signal…');
      set(q('[data-add=camera]'), 'hid', practice || !can.camera || !!this.h.camera); set(q('[data-add=usb]'), 'hid', !can.usb || !cam || !!st.board && gone !== 'board'); set(q('[data-c]'), 'hid', !off); set(q('[data-no]'), 'hid', !off); set(q('[data-d]'), 'hid', off); set(q('[data-on]'), 'hid', !live); { let n = 0; for (const x of $$('h3[data-h]', s)) if (!x.closest('[hidden]')) set(x, 'text', `${++n}. ${x.dataset.h}`); } if (!live) return;
      if (!this.base) this.base = L; const mv = this.recent(L); for (const k of this.moved(this.base, L)) this.seen[k] = true;
      for (const [k] of PARTS) { const li = q(`.hparts [data-k=${k}]`), v = L[k]; tog(li, 'ok', !!this.seen[k]); tog(li, 'none', v === null && !(k === 'lock' && cam)); if (k === 'lock') set($('span', li), 'text', v === null && cam ? 'Nothing to test here' : 'Press it once'); tog(li, 'mv', mv.includes(k)); set($('em', li), 'text', v === null ? k === 'lock' && cam ? 'The camera sees it' : 'No sensor. Use the screen' : k === 'wheel' || k === 'slide' ? Math.round(v * 100) + '%' : k === 'lock' ? (v ? 'pressed' : 'up') : k === 'micro' ? v.toFixed(1) + ' turns' : k === 'roll' ? Math.round(v) + '°' : v.toFixed(0) + ' mm'); }
      moveDrawing(pic, L, mv);
      const done = this.calibrated(), able = L.wheel !== null, apart = L.slide !== null && !practice && (cam || !able), slid = store.get('handleCal', {}).slideClosed != null; set(q('[data-calbox]'), 'hid', !this.doCal); set(q('[data-a=recal]'), 'hid', this.doCal || !able); set(q('[data-a=recal]'), 'text', cam && !only ? 'Set the wheel' : done ? 'Set them again' : 'Set the end points'); tog(q('[data-a=recal]'), 'go', !done && !cam); set(q('[data-a=reslide]'), 'hid', this.doCal || !apart); set(q('[data-a=reslide]'), 'text', slid ? 'Set the slide again' : 'Set the slide'); tog(q('[data-a=reslide]'), 'go', !slid);
      set(q('[data-a=repush]'), 'hid', this.doCal || practice || L.advance === null); set(q('[data-a=repush]'), 'text', store.get('handleCal', {}).advGain != null ? 'Set push and pull again' : 'Set push and pull');
      set(q('[data-calnote]'), 'text', this.doCal ? `${COUNT[this.calTo - this.calFrom]} short moves teach the simulator ${this.calFrom === 5 ? 'how far the catheter goes, and which way. You need a ruler and a piece of tape' : this.calFrom ? 'how far the slide goes' : 'where this handle clicks and stops'}.` : practice ? 'The practice handle is already set.' : !able ? 'Nothing reads the wheel yet. Add the camera, or check the clip on the wheel. Until then it is turned on the screen.' : cam ? `The camera knows ${only ? 'them' : 'those of the wheel'} from photographs of the handle. If the three yellow lines under the picture do not fit yours, set them here.${!apart ? '' : slid ? ' The slide is set too.' : ' The slide has to be shown once.'}` : done ? 'Set, and remembered in this browser. Do it again if the clip has been moved.' : 'Not set yet. Until then the wheel on the screen will not match the real one.');
      if (this.doCal) { steps.forEach((li, i) => { set(li, 'hid', i < this.calFrom || i >= this.calTo); set(li, 'cls', i < this.cal ? 'ok' : i === this.cal ? 'cur' : ''); }); set(q('[data-calerr]'), 'text', this.msg); }
      // the board counts from power-up and takes the wheel to be all the way back then, so its 0% proves nothing until the trainee has said so once
      if (practice && this.backBoot === undefined) this.backBoot = this.h.ctl.boot; const w = L.wheel === null || L.wheel <= 0.015 && (cam || this.backBoot === this.h.ctl.boot); set(q('[data-a=zero]'), 'hid', w || !done || this.doCal || cam); set(q('[data-r=slide]'), 'hid', cam && L.slide === null); const sl = L.slide === null || L.slide <= 0.08; tog(q('[data-r=wheel]'), 'ok', w); tog(q('[data-r=slide]'), 'ok', sl); const b = q('[data-a=done]'), fresh = !inCase; set(b, 'text', fresh ? 'Back to the home screen' : 'Back to the case'); tog(b, 'go', done && !this.doCal && (inCase || (w && sl))); $$('.hready', s).forEach(x => set(x, 'hid', inCase)); set(q('[data-a=land]'), 'hid', !only || inCase || !$('#ack').checked || !w);
    }; this.live();
  }
  mark() {
    const steps = this.h.calibrate.steps, r = this.h.calibrate.mark(steps[this.cal].id); if (!r.ok) { this.msg = r.message; this.cal = this.cal >= 5 ? 5 : this.cal >= 3 ? 3 : 0; if (this.h.live && this.h.live.slide === null && this.cal === 3) { this.doCal = false; } return; }
    this.msg = ''; this.cal++; if (this.cal === 3) this.backBoot = this.h.ctl.boot; if (r.done || this.cal === this.calTo || (this.cal === 3 && !this.on('slide'))) { this.doCal = false; this.ui.beep('ok'); }
  }

  // ---------------------------------------------------------------- the practice handle: a pretend handle worked with the mouse. It goes through the same link as the real one
  practicePad() {
    const e = el('div', 'hpad', `<div class="lab"><span>Practice handle</span><span>in place of the real one</span></div><div class="g"><button type="button" data-m="back">⟳ Wheel back</button><button type="button" data-m="turn">Wheel on ⟲</button><button type="button" data-m="lock">Lock button</button><button type="button" data-m="micro">MICRO wheel</button><button type="button" data-m="sfwd">Slide forward</button><button type="button" data-m="sback">Slide back</button><button type="button" data-m="rl">⟲ Twist</button><button type="button" data-m="rr">Twist ⟳</button><button type="button" data-m="push">Push in</button><button type="button" data-m="pull">Pull out</button></div>`);
    for (const b of $$('button', e)) this.ui.hold(b, () => { this.held = b.dataset.m; if (this.held === 'lock' && this.h.test) this.h.test.press(true); }, () => { this.held = null; if (this.h.test) this.h.test.press(false); }); return e;
  }
  drivePad(dt, playing) {
    const v = this.h.test, S = this.ui.sim, m = this.held; if (!m) return; const root = (S.phase >= 4 && S.phase <= 7) || (S.phase === 8 && S.dev.s > S.lm.ann - 60), mm = (root ? 9 : 28) * dt;
    if (m === 'turn') { v.turn(0.24 * dt); if (playing && S.dev.locked && !v.unlocked) S.act.wheel(0.048 * dt); }   // at the lock the wheel turns on and clicks
    if (m === 'back') v.turn(-0.5 * dt); if (m === 'micro') v.micro += 0.6 * dt; if (m === 'sfwd') v.slideMm = Math.max(0, v.slideMm - 40 * dt); if (m === 'sback') v.slideMm = Math.min(60, v.slideMm + 40 * dt); if (m === 'rl') v.roll -= 22 * dt; if (m === 'rr') v.roll += 22 * dt;
    if (m === 'push') { v.adv += mm; if (S.phase === 1) v.roll += 12 * dt; } if (m === 'pull') { v.adv -= mm; if (S.phase === 8) v.roll -= 12 * dt; }   // one mouse cannot push and twist at once, so the practice handle adds the slow twist
  }
}
