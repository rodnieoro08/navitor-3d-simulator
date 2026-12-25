// The camera link: a webcam, or an iPhone used as one, looks at the deployment window of an untouched handle. window.js finds the marker in each picture, and the
// controller gets it as the position of the wheel. The picture stays in this page: nothing is kept and nothing is sent.
//   const c = await openCamera(onSample, onClose, { id })   call it from a click. id: one of c.list(), or nothing for the usual camera
//   c.video                         the live picture, a hidden <video> to draw from
//   await c.list()                  [{ id, name }] of all cameras.    c.id: the one in use
//   c.aim(front, back, marker)      the two ends of the window, [x, y] in pixels of the video, with the wheel all the way back (else tap the marker too). '' or what is wrong
//   c.seen                          { ends, marker: [x, y], found, why } to draw over the picture, or null before aim()
//   c.trouble                       '' or one line for the screen
import { WindowReader, CLOSED, LOCK, OPEN } from './window.js';
import { SENSOR } from './protocol.js';
export const CAMERA_CAL = { wheel0: CLOSED * 100, wheelLock: LOCK * 100, wheelFull: OPEN * 100 };   // hundredths of a mm along the window
export const canCamera = () => typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
const HOLD = 1.5, SAY = 0.5, SMALL = 110;   // seconds that a hidden window counts as standing still, and until the screen says so; pixels
const WHY = { NotAllowedError: 'The camera is not allowed here yet. Allow it for this page, then press Camera again. If your browser does not ask, open the page in Chrome on a computer.', NotFoundError: 'No camera was found.', NotReadableError: 'The camera is busy or did not start. Close other apps that use it, then try again.', OverconstrainedError: 'That camera is no longer there. Choose another one.' };
export async function openCamera(onSample, onClose, { id = null, media = navigator.mediaDevices } = {}) {
  const ask = (which) => media.getUserMedia({ audio: false, video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...which } }), any = { facingMode: { ideal: 'environment' } };
  let stream; try { stream = await ask(id ? { deviceId: { exact: id } } : any).catch(e => { if (id && e.name === 'OverconstrainedError') return ask(any); throw e; }); } catch (e) { throw new Error(WHY[e.name] || `The camera did not start: ${e.message}`); }   // the camera of last time may be gone
  const track = stream.getVideoTracks()[0], video = document.createElement('video'), canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true }), r = new WindowReader(); let stop = false, last = null, blind = 0, seen = null;
  video.muted = true; video.playsInline = true; video.autoplay = true; video.srcObject = stream; const end = () => { if (stop) return; stop = true; for (const t of stream.getTracks()) t.stop(); video.srcObject = null; video.remove(); onClose(); }; track.addEventListener('ended', end); video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none'; document.body.append(video); try { await video.play(); } catch { /* it starts by itself */ }   // on the page, because some browsers stop a video that is not
  const take = (c) => { // that part of the picture, as pixels
    const w = Math.max(8, Math.round(c.w * c.k)), k = w / c.w, h = Math.max(8, Math.round(c.h * k)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } g.drawImage(video, c.x, c.y, c.w, h / k, 0, 0, w, h); return { data: g.getImageData(0, 0, w, h).data, width: w, height: h, x: c.x, y: c.y, k };
  };
  const look = (now) => {
    if (stop) return; next(); const W = video.videoWidth, H = video.videoHeight; if (!W || !r.ready) return; const dt = last === null ? 1 / 30 : Math.min(0.5, (now - last) / 1000); last = now;
    const z = r.read(take(r.wants(W, H)), dt); blind = z.found ? 0 : blind + dt; seen = { ends: z.ends, marker: r.place(r.at), found: z.found, why: z.why };
    if (blind < HOLD) onSample({ wheel: Math.round(z.mm * 100), sensors: SENSOR.wheel, buttons: 0, boot: 'camera', fixed: true });
  };
  const next = () => { if (video.requestVideoFrameCallback) video.requestVideoFrameCallback((now) => look(now)); else setTimeout(() => look(performance.now()), 33); }; next();
  return {
    video, lines: { bad: 0, push() { } }, reader: r, id: (track.getSettings && track.getSettings().deviceId) || id, close: async () => { stop = true; for (const t of stream.getTracks()) t.stop(); video.srcObject = null; video.remove(); },
    async list() { const L = (await media.enumerateDevices()).filter(d => d.kind === 'videoinput'); return L.map((d, i) => ({ id: d.deviceId, name: d.label || `Camera ${i + 1}` })); },
    aim(front, back, marker = null) {
      const W = video.videoWidth, H = video.videoHeight, long = Math.hypot(front[0] - back[0], front[1] - back[1]); if (!W) return 'The camera has not sent a picture yet.'; if (long < SMALL) return 'The window is too small in the picture. Bring the camera closer, then tap its two ends again.';
      const start = (n) => r.start(take({ x: 0, y: 0, w: W, h: H, k: Math.min(1, n / long) }), front, back, marker); if (!start(340) || r.slanted && !start(r.fine)) return 'The window could not be read there. Tap its two ends again.'; last = null; blind = 0; seen = { ends: r.ends, marker: r.place(r.at), found: true, why: '' }; return '';
    },
    get seen() { return r.ready ? seen : null; },
    get trouble() { return !r.ready ? 'Show the camera the two ends of the window.' : blind > SAY ? seen.why === 'covered' ? 'Something is in front of the window. Move your hand so that the camera can see it.' : 'The camera cannot see the window. Bring the handle back into the picture.' : ''; },
  };
}
