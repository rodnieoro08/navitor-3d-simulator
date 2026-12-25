// The one door into the real handle. The interface uses only this file.
//   const h = createHandle(sim, { store, onMove });      store: { get(key, default), set(key, value) }   onMove: the user moved a real part (stop a demo)
//   await h.connect('usb' | 'bluetooth' | 'camera' | 'test', o)   call it from a click. Throws an Error with a message fit to show. o: for the camera { id }
//                The camera and one sensor board (by USB or Bluetooth) can be connected at the same time: then the camera gives the wheel and the board all the rest
//   await h.disconnect(which)    'camera', 'board', or nothing for everything
//   h.step(dt)   just before every sim.update(dt)        h.idle(dt)   instead, while paused or on another screen, so movement then is thrown away
//   h.status     { state: 'off' | 'waiting' | 'live', kind, board, quiet, gone, advice }     kind: 'camera' while there is one, else the board's 'usb' or 'bluetooth', or 'test'. board: 'usb', 'bluetooth' or null
//                quiet: 'camera' or 'board', the one of the two that sends nothing, so that the case waits. gone: it has ended by itself, so it has to be connected again or given up
//                advice: one line telling the user how to match the real part to the screen, or ''
//   h.live       null, or { wheel, lock, slide, micro, roll, advance, badLines }; a control without a working sensor is null
//   h.calibrate  { steps, mark(id), reset(), zero() }    mark returns { ok, done, message }. zero(): the real wheel is all the way back now. Marks made with the practice handle are not kept
//                The last two steps, pushFrom and pushTo, are for the roller of the base unit and can be done by themselves, at any time: they give how far and which way the catheter goes
//                The board counts from power-up. After it was off, the wheel is taken to be all the way back, or in a case where it was; turning it back to its stop puts that right
//   h.camera     the camera, if there is one: the live picture, the list of cameras, and aim() to show it the window. See camera.js. 'waiting' until then
//   h.test       the pretend handle while kind is 'test': turn(turns), press(on), and the fields slideMm, micro, roll, adv
import { HandleController, DEFAULT_CAL } from './controller.js';
import { VirtualHandle } from './virtual.js';
import { LineReader, COUNTS, SENSOR } from './protocol.js';
import { openUsb, openBluetooth, canUsb, canBluetooth } from './link.js';
import { openCamera, canCamera, CAMERA_CAL } from './camera.js';
export const STEPS = [['wheel0', 'Turn the deployment wheel all the way back'], ['wheelLock', 'Turn it with the arrow until it clicks'], ['wheelFull', 'Press the lock button and turn to the end'], ['slideOpen', 'Push the macro slide fully forward'], ['slideClosed', 'Press both slide buttons and pull back fully'], ['pushFrom', 'Stick a piece of tape on the catheter, 100 mm in front of the base unit'], ['pushTo', 'Push the catheter in until the tape touches the base unit']].map(([id, text]) => ({ id, text }));
const LATE = 0.3;   // seconds without a reading until a link counts as silent
const PUSH = 100;   // mm between the marks pushFrom and pushTo, by the ruler
export function createHandle(sim, { store = { get: (k, d) => d, set() { } }, onMove = () => { }, open = { usb: openUsb, bluetooth: openBluetooth, camera: openCamera } } = {}) {
  const ctl = new HandleController(sim); ctl.onMove = onMove; let eye = null, board = null, v = null, lines = null, pend = {}, src = null;   // eye: the camera, board: the sensor board. Each { kind, link, last, age }, and link is null once it has ended by itself while the other one goes on. src: where the wheel is read
  const late = (x) => !x.link || x.age > LATE, two = () => !!(eye && board);
  const plain = () => ({ ...DEFAULT_CAL, ...(v ? { slideClosed: 600 } : {}), ...(eye ? CAMERA_CAL : {}) });
  const use = () => { ctl.cal = v ? plain() : { ...plain(), ...store.get('handleCal', {}), ...(eye ? { ...CAMERA_CAL, ...store.get('cameraCal', {}) } : {}) }; const now = v ? 'test' : eye ? 'camera' : board ? 'board' : src; if (now !== src) ctl.forget(); else { ctl.raw = null; ctl.clear(); } src = now; for (const k of ['rot', 'adv', 'macro']) sim.input[k] = 0; };   // the marks of the camera are along the window, those of a board are turns. A board that comes back in a case goes on from where its wheel was
  // with both, each line of the board goes on together with the wheel as the camera sees it. While either is silent nothing goes on, so that the case waits
  const got = (x, s) => { x.last = s; x.age = 0; if (x !== eye && x !== board) return; if (!two()) ctl.feed(s); else if (x === board && eye.last && !late(eye)) ctl.feed({ ...s, wheel: eye.last.wheel, sensors: s.sensors | SENSOR.wheel, fixed: true }); };
  const ended = (x) => { x.over = true; if (x !== eye && x !== board) return; x.link = null; if (two() && (eye.link || board.link)) return; eye = board = null; use(); };
  const older = (dt) => { if (v) lines.push(v.line(dt)); for (const x of [eye, board]) if (x) x.age += dt; };
  // the catheter is pushed in by a known distance: that gives the true size of the roller and, if the sensor sits the other way round, the direction
  const push = (id, r) => {
    const no = (message) => { delete pend.push; return { ok: false, done: false, message }; }; if (!ctl.has('shaft')) return no('The roller of the base unit is not working. Check its cable.');
    if (id === 'pushFrom') { pend.push = r; return { ok: true, done: false, message: '' }; }
    const from = pend.push; if (!from || from.boot !== r.boot) return no('The base unit was switched off in between. Start again with the tape.'); const mm = (r.adv - from.adv) / 100, far = Math.abs(mm);
    if (far < 5) return no('The roller did not turn. It has to rest on the catheter. Start again with the tape.'); if (far < PUSH * 0.7 || far > PUSH * 1.4) return no(`The roller felt ${far.toFixed(0)} mm, not about ${PUSH}. Check that it rests on the catheter and does not slip, then start again with the tape.`);
    const o = { advSign: Math.sign(mm), advGain: PUSH / far }; Object.assign(ctl.cal, o); if (!v) store.set('handleCal', { ...store.get('handleCal', {}), ...o }); delete pend.push; return { ok: true, done: true, message: 'Push and pull are set.' };
  };
  use(); const h = {
    can: { usb: canUsb(), bluetooth: canBluetooth(), camera: canCamera(), test: true }, ctl,
    async connect(k, o) {
      if (k === 'test') { await h.disconnect(); v = new VirtualHandle(); lines = new LineReader(s => ctl.feed(s)); use(); return; }
      const cam = k === 'camera', was = cam ? eye : board; if (v) await h.disconnect(); else if (was && was.link) await h.disconnect(cam ? 'camera' : 'board');
      const x = { kind: k, link: null, last: null, age: LATE }; try { x.link = await open[k](s => got(x, s), () => ended(x), o); } catch (e) { throw cam ? e : new Error(e.name === 'NotFoundError' ? 'No handle was chosen.' : `Could not connect: ${e.message}`); }
      if (x.over) throw new Error('The connection ended at once. Try again.'); if (cam) eye = x; else board = x; use();
    },
    async disconnect(which) { const out = [which === 'board' ? null : eye, which === 'camera' ? null : board].filter(Boolean); if (out.includes(eye)) eye = null; if (out.includes(board)) board = null; if (!which) v = lines = null; if (eye && !eye.link || board && !board.link) eye = board = null; use(); for (const x of out) if (x.link) await x.link.close(); },
    step(dt) { older(dt); if (v || eye || board) ctl.tick(dt); },
    idle(dt) { older(dt); ctl.idle(dt); },
    get test() { return v; },
    get camera() { return eye && eye.link; },
    get status() {
      const quiet = eye && late(eye) ? 'camera' : board && late(board) ? 'board' : '', on = v || eye || board;
      return { state: !on ? 'off' : ctl.raw && ctl.age < LATE ? 'live' : 'waiting', kind: v ? 'test' : eye ? 'camera' : board ? board.kind : null, board: board ? board.kind : null, quiet, gone: quiet === 'camera' && !eye.link || quiet === 'board' && !board.link, advice: !on ? '' : h.camera && h.camera.trouble || (quiet === 'board' && eye ? 'No signal from the base unit.' : ctl.advice()) };
    },
    get live() { const r = ctl.raw, on = (k, x) => ctl.has(k) ? x : null, L = lines || board && board.link && board.link.lines; return r && { wheel: on('wheel', Math.min(1, Math.max(0, ctl.fraction(r.wheel)))), lock: on('lock', !!(r.buttons & 1)), slide: on('slide', ctl.slideFrac(r.slide)), micro: on('micro', r.micro / COUNTS), roll: on('roll', r.roll / 100), advance: on('shaft', ctl.pushed(r.adv)), badLines: L ? L.bad : 0 }; },
    calibrate: {
      steps: STEPS, reset() { pend = {}; if (eye) store.set('cameraCal', {}); if (board) store.set('handleCal', {}); ctl.setCal({ ...plain(), boot: null }); },
      zero() { if (!ctl.has('wheel')) return false; ctl.reads(0); ctl.clear(); return true; },
      mark(id) {
        const r = ctl.raw, slide = id.startsWith('slide'); if (!r) return { ok: false, done: false, message: 'No signal from the handle.' }; if (id.startsWith('push')) return push(id, r); if (!ctl.has(slide ? 'slide' : 'wheel')) return { ok: false, done: false, message: `The ${slide ? 'macro slide' : 'wheel'} sensor is not working. Check the clip.` };
        pend[id] = slide ? r.slide : r.wheel; const c = pend, save = (key, o) => { ctl.setCal(o); if (!v) store.set(key, { ...store.get(key, {}), ...o }); };
        if (id === 'wheelFull') { const a = c.wheelLock - c.wheel0, b = c.wheelFull - c.wheelLock; if (!(Math.abs(a) >= COUNTS / 4 && Math.abs(b) >= COUNTS / 20 && a * b > 0)) { pend = {}; return { ok: false, done: false, message: 'Those three wheel positions do not fit together. Start again with the wheel turned all the way back.' }; } save(eye ? 'cameraCal' : 'handleCal', { wheel0: c.wheel0, wheelLock: c.wheelLock, wheelFull: c.wheelFull, boot: r.boot }); }
        if (id === 'slideClosed') { if (!(Math.abs(c.slideClosed - c.slideOpen) >= 50)) { delete pend.slideOpen; return { ok: false, done: false, message: 'The slide hardly moved. Push it fully forward and start again there.' }; } save('handleCal', { slideOpen: c.slideOpen, slideClosed: c.slideClosed }); pend = {}; return { ok: true, done: true, message: 'The handle is calibrated.' }; }
        return { ok: true, done: false, message: '' };
      },
    },
  }; return h;
}
