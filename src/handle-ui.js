// Everything the trainee sees of the real handle: connecting it, checking it, setting its end points, the "match the screen" prompt, and what happens when it goes
// quiet. The handle itself is src/handle/, reached only through createHandle().
import { store, el, set, tog, $, $$ } from './dom.js';

const PARTS = [['wheel', 'Deployment wheel', 'Turn it a little each way', 0.05], ['lock', 'Lock button', 'Press it once', 1], ['slide', 'Macro slide', 'Press both buttons and slide it', 0.15], ['micro', 'MICRO wheel', 'Turn it a little', 0.15], ['roll', 'Handle rotation', 'Twist the whole handle', 8], ['advance', 'Push and pull', 'Move the handle in and out', 4]];
const KIND = { usb: 'by USB', bluetooth: 'by Bluetooth', test: 'as a practice handle' };
const DRAWING = `<svg class="hdraw" viewBox="0 0 640 128" role="img" aria-label="The handle. A part lights up when its sensor sees it move."><defs><linearGradient id="hs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fdfefe"/><stop offset=".5" stop-color="#e2e7ee"/><stop offset="1" stop-color="#a9b4c3"/></linearGradient></defs>
  <g data-p="advance"><path d="M2 64C2 44 14 38 34 34L150 22C190 17 210 12 230 12L340 24H480V104H340L230 116C210 116 190 111 150 106L34 94C14 90 2 84 2 64Z" fill="url(#hs)"/></g><rect x="22" y="48" width="138" height="32" rx="16" fill="#c4ccd7"/><rect x="29" y="55" width="124" height="18" rx="5" fill="#fff"/><path data-i d="M0 50l6 -8h-12zM-2 50h4v28h-4z" fill="#1c5fc4"/>
  <g data-p="lock"><circle cx="184" cy="64" r="15" fill="#fff" stroke="#9aa6b6" stroke-width="2"/></g><g data-p="wheel"><rect x="228" y="4" width="78" height="120" rx="12" fill="#2f6fcb"/><g data-ribs stroke="#143264" stroke-width="5"></g></g>
  <g data-rear><g data-p="slide"><path d="M490 30C520 6 574 8 592 40C600 56 600 72 592 88C574 120 520 122 490 98Z" fill="url(#hs)"/><rect x="502" y="8" width="42" height="17" rx="8.500" fill="#3f86e6"/><rect x="502" y="103" width="42" height="17" rx="8.500" fill="#3f86e6"/></g><g data-p="micro"><rect x="550" y="36" width="22" height="56" rx="7" fill="#39424f"/></g></g>
  <g data-p="roll" fill="none" stroke="#3d4a5c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M392 84a24 24 0 1 1 26 0m2 -11l-2 11 11 2"/></g></svg>`;

export class HandleUI {
  constructor(ui, handle) {
    this.ui = ui; this.h = handle; this.fit = {}; this.using = false; this.quiet = 0; this.held = null; this.seen = {}; this.base = null; this.cal = 0; this.msg = ''; this.busy = false;
    this.match = el('div', 'hmatch', '<div class="t"><i></i><b></b></div><div class="k"><span><i></i>screen</span><span><b></b>real wheel</span></div>'); this.match.hidden = true; $('#gProg').after(this.match);
    this.pad = this.practicePad(); this.pad.hidden = true; $('#foot2').before(this.pad); $('#btnHandle').onclick = () => this.setup(); $('#handleBtn').onclick = () => this.setup();
  }
  on(k) { return this.using && !!this.fit[k]; }                    // this control is worked on the handle, so its button is not needed
  get key() { return this.using ? PARTS.map(p => +!!this.fit[p[0]]).join('') : ''; }
  get input() { return !this.using ? 'screen' : this.h.status.kind === 'test' ? 'practice handle' : 'handle'; }
  calibrated() { return this.h.status.kind === 'test' || store.get('handleCal', {}).wheelLock != null; }

  // ---------------------------------------------------------------- the clock. Called in place of the adapter, once per simulation step
  tick(dt, playing) {
    const h = this.h; const demo = this.ui.demo.on; if (this.h.test) this.drivePad(dt, playing && !demo);
    if (playing && !demo) { if (this.wasDemo) h.ctl.clear(); h.step(dt); } else h.idle(dt);                       // "Show me" moves the screen, not the handle: the two are matched again afterwards
    if (playing && demo) { const L = h.live; if (!this.wasDemo) this.demoAt = L; else if (L && this.demoAt && this.moved(this.demoAt, L).length) this.ui.demo.stop(); } this.wasDemo = playing && demo;
    const L = h.live, st = h.status.state; if (st === 'live' && L) { this.quiet = 0; this.using = true; for (const p of PARTS) this.fit[p[0]] = L[p[0]] !== null; } else if (this.using) this.quiet += dt;
  }
  moved(a, b) { return PARTS.filter(([k, , , by]) => a[k] !== null && b[k] !== null && (k === 'lock' ? b[k] && !a[k] : Math.abs(b[k] - a[k]) >= by)).map(p => p[0]); }

  // ---------------------------------------------------------------- the instruction in the words of the handle
  advice() { return this.using && this.ui.sim.started && !this.ui.sim.finished && !this.ui.demo.on && this.quiet < 0.5 ? this.h.status.advice : ''; }
  words(t) {
    if (this.on('wheel')) t = t.replace(' Or hold Deploy.', '').replace('Keep holding Re-sheath until', 'Keep turning the wheel back until').replace('Hold Re-sheath until', 'Turn the wheel back until');
    if (this.on('micro')) t = t.replace('Hold the MICRO wheel to close', 'Turn the MICRO wheel with the arrow to close'); if (this.on('slide')) t = t.replace('Hold the macro slide to close', 'Press both macro slide buttons and pull back to close');
    if (this.on('lock')) t = t.replace('Press the lock button.', 'Press the lock button on the handle.'); if (this.on('roll')) t = t.replace('Turn the system until', 'Turn the handle until').replace(/^Turn until/, 'Turn the handle until');
    if (this.on('advance')) t = t.replace('Hold Advance', 'Push the handle forward').replace('Hold Pull back', 'Pull the handle back').replace(/eep holding/, 'eep going'); return t;
  }

  // ---------------------------------------------------------------- about 15 times a second
  refresh() {
    const S = this.ui.sim, st = this.h.status, screen = this.ui.root.dataset.screen, chip = $('#btnHandle'), quiet = this.quiet > 0.5;
    set(chip, 'hid', !this.using || screen !== 'case'); tog(chip, 'lost', quiet); set($('span', chip), 'text', quiet ? 'No signal' : st.kind === 'test' ? 'Practice handle' : 'Handle'); set($('#handleBtn span'), 'text', this.using ? `Handle connected ${KIND[st.kind] || ''}` : 'Use the real handle'); tog($('#handleBtn'), 'ready', this.using && !quiet);
    const a = this.advice(), L = this.h.live, wheel = !!a && a.startsWith('Turn the real wheel') && L; set(this.match, 'hid', !wheel); if (wheel) { set($('.t i', this.match), '$left', (S.dev.f * 100).toFixed(1) + '%'); set($('.t b', this.match), '$left', (L.wheel * 100).toFixed(1) + '%'); }
    set(this.pad, 'hid', !this.h.test); if (this.h.test) { const home = this.sheet && this.sheet.isConnected && !$('#modal').hidden ? $('[data-pad]', this.sheet) : null; if (home ? this.pad.parentNode !== home : this.pad.parentNode !== $('#panel')) { this.held = null; if (home) home.append(this.pad); else $('#foot2').before(this.pad); } }
    if (this.quiet > 1 && screen === 'case' && S.started && !S.finished && $('#modal').hidden) this.lost();
    if (this.sheet && this.sheet.isConnected && !$('#modal').hidden && this.live) { this.live(); if (document.activeElement === document.body) this.sheet.focus({ preventScroll: true }); }   // the button just pressed may have gone, and Escape must still work
  }

  // ---------------------------------------------------------------- the handle went quiet during a case
  lost() {
    this.ui.demo.stop(); const off = this.h.status.state === 'off', kind = this.kind, s = this.ui.openSheet(`<div class="shead"><h2>The handle has gone quiet</h2></div><p class="lead">The case is paused. Check the cable or the battery. ${off ? 'Then connect it again.' : 'The case carries on by itself when the signal is back.'}</p><p class="herr" data-err></p>
      <div class="btns">${off ? '<button class="go" type="button" data-a="again">Connect again</button>' : ''}<button type="button" data-a="screen">Carry on with the on-screen controls</button></div>`, true); this.sheet = s;
    this.live = () => { if (this.quiet === 0 && this.h.status.state === 'live') { this.live = null; this.ui.closeSheet(); } }; const again = $('[data-a=again]', s); if (again) again.onclick = () => this.connect(kind, s); $('[data-a=screen]', s).onclick = async () => { this.live = null; await this.drop(); this.ui.closeSheet(); };
  }
  async drop() { this.using = false; this.quiet = 0; this.fit = {}; this.seen = {}; this.base = null; await this.h.disconnect(); this.ui.key = ''; }
  async connect(kind, s) {
    if (this.busy) return; this.busy = true; const err = $('[data-err]', s); err.textContent = kind === 'test' ? '' : 'Choose the handle in the window that your browser opens.';
    try { this.seen = {}; this.base = null; this.cal = 0; this.backBoot = undefined; await this.h.connect(kind); this.kind = kind; this.quiet = 0; err.textContent = ''; } catch (e) { err.textContent = e.message; } this.busy = false; this.live && this.live();
  }

  // ---------------------------------------------------------------- set-up: connect, check, set the end points, start position
  setup() {
    const ui = this.ui, can = this.h.can, inCase = ui.root.dataset.screen === 'case'; this.cal = 0; this.msg = ''; this.seen = {}; this.base = null; this.doCal = false; if (!$('#modal').hidden) ui.closeSheet();
    const s = this.sheet = ui.openSheet(`<div class="shead"><h2>The real handle</h2><button class="icon" data-x aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <section data-s="connect"><h3>1. Connect</h3><p class="src" data-state></p><div class="btns" data-c><button type="button" data-k="usb">USB cable</button><button type="button" data-k="bluetooth">Bluetooth</button><button type="button" data-k="test">Practice handle<small>no hardware needed</small></button></div><div class="btns" data-d hidden><button type="button" data-a="off">Disconnect</button></div><p class="herr" data-err role="status"></p><p class="src" data-no></p></section>
      <div data-on hidden>${DRAWING}<div data-pad></div>
      <section><h3>2. Move each part once</h3><ul class="hparts">${PARTS.map(([k, name, how]) => `<li data-k="${k}"><i>✓</i><div><b>${name}</b><span>${how}</span></div><em></em></li>`).join('')}</ul></section>
      <section data-s="cal"><h3>3. Set the end points</h3><p class="src" data-calnote></p><div class="hcal" data-calbox><ol>${this.h.calibrate.steps.map(q => `<li>${q.text}</li>`).join('')}</ol><p class="herr" data-calerr role="status"></p><button class="go" type="button" data-a="mark">Done, it is there</button></div><div class="btns"><button type="button" data-a="recal">Set the end points</button></div></section>
      <section><h3>4. Ready to start</h3><ul class="hready"><li data-r="wheel"><i>✓</i>Turn the wheel back until it stops</li><li data-r="slide"><i>✓</i>Macro slide fully forward</li></ul><div class="btns"><button type="button" data-a="zero">The wheel is all the way back</button><button class="big" type="button" data-a="done"></button></div></section></div>`);
    const q = (x) => $(x, s), no = []; for (const k of ['usb', 'bluetooth']) if (!can[k]) { q(`[data-k=${k}]`).disabled = true; no.push(k === 'usb' ? 'USB' : 'Bluetooth'); } q('[data-no]').textContent = no.length ? `This browser cannot use ${no.join(' or ')}. Open the trainer in Chrome or Edge on a computer to connect the handle.` : ''; if (ui.phone.matches) q('[data-k=test]').hidden = true;
    $$('[data-c] button', s).forEach(b => { b.onclick = () => this.connect(b.dataset.k, s); }); q('[data-a=off]').onclick = () => this.drop(); q('[data-a=recal]').onclick = () => { this.doCal = true; this.cal = 0; this.msg = ''; this.live(); }; q('[data-a=mark]').onclick = () => this.mark(); q('[data-a=zero]').onclick = () => { if (this.h.calibrate.zero()) this.backBoot = this.h.ctl.boot; this.live(); }; q('[data-a=done]').onclick = () => { ui.closeSheet(); };
    $('[data-ribs]', s).innerHTML = Array.from({ length: 12 }, () => '<path/>').join(''); const ribs = $$('[data-ribs] path', s), steps = $$('.hcal li', s);
    this.live = () => {
      const st = this.h.status, L = this.h.live, live = st.state === 'live' && !!L, off = st.state === 'off'; set(q('[data-state]'), 'text', off ? 'Plug the base unit into this computer, or switch it on, then choose how to connect.' : live ? `Connected ${KIND[st.kind]}.` : 'Connected. Waiting for the first signal…'); set(q('[data-c]'), 'hid', !off); set(q('[data-no]'), 'hid', !off); set(q('[data-d]'), 'hid', off); set(q('[data-on]'), 'hid', !live); if (!live) return;
      if (!this.base) this.base = L; const mv = this.last ? PARTS.filter(([k, , , by]) => L[k] !== null && this.last[k] !== null && (k === 'lock' ? L[k] : Math.abs(L[k] - this.last[k]) > by / 60)).map(p => p[0]) : []; this.last = L; for (const k of this.moved(this.base, L)) this.seen[k] = true;
      for (const [k] of PARTS) { const li = q(`.hparts [data-k=${k}]`), v = L[k]; tog(li, 'ok', !!this.seen[k]); tog(li, 'none', v === null); tog(li, 'mv', mv.includes(k)); set($('em', li), 'text', v === null ? 'No sensor. Use the screen' : k === 'wheel' || k === 'slide' ? Math.round(v * 100) + '%' : k === 'lock' ? (v ? 'pressed' : 'up') : k === 'micro' ? v.toFixed(1) + ' turns' : k === 'roll' ? Math.round(v) + '°' : v.toFixed(0) + ' mm'); const p = q(`.hdraw [data-p=${k}]`); tog(p, 'mv', mv.includes(k)); }
      if (L.wheel !== null) { set(q('[data-i]'), 'transform', `translate(${(29 + 124 * L.wheel).toFixed(1)} 0)`); ribs.forEach((r, i) => { const a = ((i * 30 + L.wheel * 1200) % 360) - 90, vis = a > -84 && a < 84; set(r, 'd', vis ? `M232 ${(64 + 56 * Math.sin(a / 57.3)).toFixed(1)}H302` : ''); }); } if (L.slide !== null) set(q('[data-rear]'), 'transform', `translate(${(L.slide * 34).toFixed(1)} 0)`);
      const done = this.calibrated(), practice = st.kind === 'test', able = L.wheel !== null; set(q('[data-calbox]'), 'hid', !this.doCal); set(q('[data-a=recal]'), 'hid', this.doCal || !able); set(q('[data-a=recal]'), 'text', done ? 'Set them again' : 'Set the end points'); tog(q('[data-a=recal]'), 'go', !done);
      set(q('[data-calnote]'), 'text', !able ? 'The wheel sensor is not working, so its end points cannot be set. Check the clip on the wheel.' : this.doCal ? 'Five short moves teach the simulator where this handle clicks and stops.' : practice ? 'The practice handle is already set.' : done ? 'Set, and remembered in this browser. Do it again if the clip has been moved.' : 'Not set yet. Until then the wheel on the screen will not match the real one.');
      if (this.doCal) { steps.forEach((li, i) => { set(li, 'cls', i < this.cal ? 'ok' : i === this.cal ? 'cur' : ''); }); set(q('[data-calerr]'), 'text', this.msg); }
      // the board counts from power-up and takes the wheel to be all the way back then, so its 0% proves nothing until the trainee has said so once
      if (practice && this.backBoot === undefined) this.backBoot = this.h.ctl.boot; const w = L.wheel === null || L.wheel <= 0.015 && this.backBoot === this.h.ctl.boot; set(q('[data-a=zero]'), 'hid', w || !done || this.doCal); const sl = L.slide === null || L.slide <= 0.08; tog(q('[data-r=wheel]'), 'ok', w); tog(q('[data-r=slide]'), 'ok', sl); const b = q('[data-a=done]'), fresh = !inCase; set(b, 'text', fresh ? 'Back to the start screen' : 'Back to the case'); tog(b, 'go', done && !this.doCal && (inCase || (w && sl))); $$('.hready', s).forEach(x => set(x, 'hid', inCase));
    }; this.live();
  }
  mark() {
    const steps = this.h.calibrate.steps, r = this.h.calibrate.mark(steps[this.cal].id); if (!r.ok) { this.msg = r.message; this.cal = this.cal >= 3 ? 3 : 0; if (this.h.live && this.h.live.slide === null && this.cal === 3) { this.doCal = false; } return; }
    this.msg = ''; this.cal++; if (this.cal === 3) this.backBoot = this.h.ctl.boot; if (r.done || (this.cal === 3 && !this.on('slide'))) { this.doCal = false; this.ui.beep('ok'); }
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
