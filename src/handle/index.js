// The one door into the real handle. The interface uses only this file.
//   const h = createHandle(sim, { store, onMove });      store: { get(key, default), set(key, value) }   onMove: the user moved a real part (stop a demo)
//   await h.connect('usb' | 'bluetooth' | 'test')        call it from a click. Throws an Error with a message fit to show
//   h.step(dt)   just before every sim.update(dt)        h.idle(dt)   instead, while paused or on another screen, so movement then is thrown away
//   h.status     { state: 'off' | 'waiting' | 'live', kind, advice }     advice: one line telling the user how to match the real part to the screen, or ''
//   h.live       null, or { wheel, lock, slide, micro, roll, advance, badLines }; a control without a working sensor is null
//   h.calibrate  { steps, mark(id), reset(), zero() }    mark returns { ok, done, message }. zero(): the real wheel is all the way back now. Marks made with the practice handle are not kept
//                The board counts from power-up. After it was off, the wheel is taken to be all the way back, or in a case where it was; turning it back to its stop puts that right
//   h.test       the pretend handle while kind is 'test': turn(turns), press(on), and the fields slideMm, micro, roll, adv
import { HandleController, DEFAULT_CAL } from './controller.js';
import { VirtualHandle } from './virtual.js';
import { LineReader, COUNTS } from './protocol.js';
import { openUsb, openBluetooth, canUsb, canBluetooth } from './link.js';
export const STEPS = [['wheel0', 'Turn the deployment wheel all the way back'], ['wheelLock', 'Turn it with the arrow until it clicks'], ['wheelFull', 'Press the lock button and turn to the end'], ['slideOpen', 'Push the macro slide fully forward'], ['slideClosed', 'Press both slide buttons and pull back fully']].map(([id, text]) => ({ id, text }));
export function createHandle(sim, { store = { get: (k, d) => d, set() { } }, onMove = () => { } } = {}) {
  const ctl = new HandleController(sim, store.get('handleCal', {})); ctl.onMove = onMove; let kind = null, link = null, v = null, saved = null, pend = {};
  const lost = () => { if (v) { ctl.cal = saved; v = null; ctl.forget(); } ctl.raw = null; ctl.clear(); for (const k of ['rot', 'adv', 'macro']) sim.input[k] = 0; kind = link = null; }, feed = (s) => ctl.feed(s);
  const pump = (dt) => { if (v) link.lines.push(v.line(dt)); };
  const h = {
    can: { usb: canUsb(), bluetooth: canBluetooth(), test: true }, ctl,
    async connect(k) {
      if (kind) await h.disconnect();
      if (k === 'test') { saved = ctl.cal; ctl.cal = { ...DEFAULT_CAL }; ctl.forget(); v = new VirtualHandle(); link = { lines: new LineReader(feed), close: async () => { } }; kind = k; return; }
      try { link = await (k === 'usb' ? openUsb : openBluetooth)(feed, lost); kind = k; } catch (e) { throw new Error(e.name === 'NotFoundError' ? 'No handle was chosen.' : `Could not connect: ${e.message}`); }
    },
    async disconnect() { const l = link; if (l) await l.close(); if (link === l) lost(); },
    step(dt) { pump(dt); if (kind) ctl.tick(dt); },
    idle(dt) { pump(dt); ctl.idle(dt); },
    get test() { return v; },
    get status() { return { state: !kind ? 'off' : ctl.raw && ctl.age < 0.3 ? 'live' : 'waiting', kind, advice: kind ? ctl.advice() : '' }; },
    get live() { const r = ctl.raw, on = (k, x) => ctl.has(k) ? x : null; return r && { wheel: on('wheel', Math.min(1, Math.max(0, ctl.fraction(r.wheel)))), lock: on('lock', !!(r.buttons & 1)), slide: on('slide', ctl.slideFrac(r.slide)), micro: on('micro', r.micro / COUNTS), roll: on('roll', r.roll / 100), advance: on('shaft', r.adv / 100), badLines: link.lines.bad }; },
    calibrate: {
      steps: STEPS, reset() { pend = {}; ctl.setCal({ ...DEFAULT_CAL, boot: null }); if (!v) store.set('handleCal', {}); },
      zero() { if (!ctl.has('wheel')) return false; ctl.reads(0); ctl.clear(); return true; },
      mark(id) {
        const r = ctl.raw, slide = id.startsWith('slide'); if (!r) return { ok: false, done: false, message: 'No signal from the handle.' }; if (!ctl.has(slide ? 'slide' : 'wheel')) return { ok: false, done: false, message: `The ${slide ? 'macro slide' : 'wheel'} sensor is not working. Check the clip.` };
        pend[id] = slide ? r.slide : r.wheel; const c = pend, save = (o) => { ctl.setCal(o); if (!v) store.set('handleCal', ctl.cal); };
        if (id === 'wheelFull') { const a = c.wheelLock - c.wheel0, b = c.wheelFull - c.wheelLock; if (!(Math.abs(a) >= COUNTS / 4 && Math.abs(b) >= COUNTS / 20 && a * b > 0)) { pend = {}; return { ok: false, done: false, message: 'Those three wheel positions do not fit together. Start again with the wheel turned all the way back.' }; } save({ wheel0: c.wheel0, wheelLock: c.wheelLock, wheelFull: c.wheelFull, boot: r.boot }); }
        if (id === 'slideClosed') { if (!(Math.abs(c.slideClosed - c.slideOpen) >= 50)) { delete pend.slideOpen; return { ok: false, done: false, message: 'The slide hardly moved. Push it fully forward and start again there.' }; } save({ slideOpen: c.slideOpen, slideClosed: c.slideClosed }); pend = {}; return { ok: true, done: true, message: 'The handle is calibrated.' }; }
        return { ok: true, done: false, message: '' };
      },
    },
  }; return h;
}
