// The picture side of the camera link: the live picture on which the trainee shows the camera the window of the handle, and the strip that shows what is read.
// The camera itself is src/handle/camera.js, reached through handle.camera.
import { set, tog, $, el } from './dom.js';
const GREEN = '#5fe3b4', YELLOW = '#ffd75e', LENS = 132, dpr = () => Math.min(2, window.devicePixelRatio || 1);
const fit = (c, w, h) => { const W = Math.round(w * dpr()), H = Math.round(h * dpr()); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } const g = c.getContext('2d'); g.setTransform(dpr(), 0, 0, dpr(), 0, 0); return g; };
const line = (g, pts, colour, width) => { for (const [w, s] of [[width + 2, 'rgba(0,0,0,.55)'], [width, colour]]) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.lineWidth = w; g.strokeStyle = s; g.stroke(); } };

export class Sight {
  constructor(handle) { this.h = handle; this.taps = []; this.mode = 'ends'; this.point = null; this.wrong = ''; this.cams = ''; }
  get html() {
    return `<section data-s="aim" hidden><h3 data-h="Show the camera the window"></h3><p class="htell" data-tell role="status"></p><div class="hcam"><canvas data-pic aria-label="Live picture of the camera"></canvas><canvas data-lens hidden></canvas></div>
      <canvas class="hstrip" data-strip hidden aria-label="The window of the handle, enlarged, with the marker that is read"></canvas><div class="hcams"><label data-cl hidden>Camera <select data-cams></select></label><button type="button" data-a="ends" hidden>Choose the ends again</button><button type="button" data-a="marker" hidden>The green line is not on the marker</button></div><p class="src">The picture stays on this computer. Nothing is recorded or sent.</p></section>`;
  }
  mount(sheet, onCamera) {
    this.s = $('[data-s=aim]', sheet); const q = (x) => $(x, this.s), pic = q('[data-pic]'), at = (e) => { const b = pic.getBoundingClientRect(), v = this.h.camera.video; return [(e.clientX - b.left) / b.width * v.videoWidth, (e.clientY - b.top) / b.height * v.videoHeight]; };
    if (!(this.h.camera && this.h.camera.reader.ready)) this.restart(); q('[data-a=ends]').onclick = () => this.restart(); q('[data-a=marker]').onclick = () => { this.mode = 'marker'; this.wrong = ''; }; q('[data-cams]').onchange = (e) => onCamera(e.target.value);
    pic.addEventListener('pointermove', e => { this.point = this.mode ? at(e) : null; }); pic.addEventListener('pointerleave', () => { this.point = null; }); pic.addEventListener('pointerdown', e => { e.preventDefault(); this.point = this.mode ? at(e) : null; if (e.pointerType === 'touch') pic.setPointerCapture(e.pointerId); }); pic.addEventListener('pointerup', e => { if (this.mode && this.h.camera) this.tap(at(e)); if (e.pointerType === 'touch') this.point = null; });
  }
  restart() { this.taps = []; this.mode = 'ends'; this.wrong = ''; this.point = null; }
  tap(p) {
    const c = this.h.camera; if (this.mode === 'ends') { this.wrong = ''; this.taps.push(p); if (this.taps.length < 2) return; this.wrong = c.aim(...this.taps); if (this.wrong) this.taps = []; else this.mode = null; }
    else { this.wrong = c.aim(...c.reader.ends, p); this.mode = this.wrong ? 'ends' : null; if (this.wrong) this.taps = []; }   // the window where it is now, not where it was tapped this.h.ctl.forget(); this.point = null;
  }
  // about 15 times a second while the set-up is open
  draw() {
    const c = this.h.camera, s = this.s; set(s, 'hid', !c); if (!c) return; const v = c.video, W = v.videoWidth, H = v.videoHeight, q = (x) => $(x, s), tell = q('[data-tell]'), aimed = !this.mode; if (!W) { set(tell, 'text', 'Waiting for the picture…'); return; }
    if (this.asked !== c) { this.asked = c; c.list().then(L => { const m = q('[data-cams]'); m.innerHTML = ''; for (const x of L) { const o = el('option'); o.value = x.id; o.textContent = x.name; o.selected = x.id === c.id; m.append(o); } set(q('[data-cl]'), 'hid', L.length < 2); }).catch(() => { }); }
    set(tell, 'text', this.wrong || (this.mode === 'marker' ? 'Click the marker in the window.' : aimed ? c.trouble || 'The green line should sit on the marker. Turn the wheel a little: the line should follow it.' : this.taps.length ? 'Now click the other end of the window.' : 'Turn the deployment wheel all the way back. Point the camera at the deployment window, close enough to fill at least half of the picture. Then click one end of the window.')); tog(tell, 'warn', !!this.wrong || aimed && !!c.trouble);
    const pic = q('[data-pic]'), w = pic.parentNode.clientWidth, h = w * H / W, g = fit(pic, w, h), k = w / W, on = (p) => [p[0] * k, p[1] * k]; set(pic, '$cursor', this.mode ? 'crosshair' : 'default'); set(pic, '$height', h + 'px'); g.drawImage(v, 0, 0, w, h);
    for (const p of this.mode ? this.taps : []) { const [x, y] = on(p); line(g, [[x - 9, y], [x + 9, y]], GREEN, 2); line(g, [[x, y - 9], [x, y + 9]], GREEN, 2); }
    if (this.mode === 'ends' && this.taps.length === 1 && this.point) line(g, [on(this.taps[0]), on(this.point)], GREEN, 1.5);
    const seen = c.seen, r = c.reader; if (aimed && seen) { const t = seen.found ? GREEN : YELLOW, y = 0.055; line(g, [r.place(-0.02, -y), r.place(1.02, -y), r.place(1.02, y), r.place(-0.02, y), r.place(-0.02, -y)].map(on), t, 1.5); line(g, [r.seat(r.at, -0.1), r.seat(r.at, 0.1)].map(on), t, 3); }
    const lens = q('[data-lens]'), p = this.mode && this.point; set(lens, 'hid', !p); if (p) { const [x, y] = on(p), z = 3.2, g = fit(lens, LENS, LENS), n = LENS / z / k; set(lens, '$left', Math.min(w - LENS, Math.max(0, x - LENS / 2)) + 'px'); set(lens, '$top', (y > LENS + 24 ? y - LENS - 24 : y + 28) + 'px'); g.fillStyle = '#000'; g.fillRect(0, 0, LENS, LENS); g.drawImage(v, p[0] - n / 2, p[1] - n / 2, n, n, 0, 0, LENS, LENS); line(g, [[LENS / 2 - 14, LENS / 2], [LENS / 2 + 14, LENS / 2]], GREEN, 1); line(g, [[LENS / 2, LENS / 2 - 14], [LENS / 2, LENS / 2 + 14]], GREEN, 1); }
    set(q('[data-strip]'), 'hid', !aimed); set(q('[data-a=ends]'), 'hid', !this.taps.length); set(q('[data-a=marker]'), 'hid', !aimed); if (aimed) this.strip(q('[data-strip]'), 64, true);
  }
  // the window turned level and enlarged, with the marker that is read and the three end points. A slanted view is straightened
  strip(canvas, h, marks) {
    const c = this.h.camera, seen = c && c.seen; if (!seen || !c.video.videoWidth) return; const r = c.reader, w = canvas.clientWidth; if (!w) return; const g = fit(canvas, w, h), [A, B] = r.ends, L = r.size(), pad = 0.04, long = w / (1 + 2 * pad), k = long / L, y = marks ? h - 26 : h, mid = (r.mid[0] + r.mid[1]) / 2 * long, at = (s) => (pad + r.lies(s)) * long;
    g.fillStyle = '#0b0f15'; g.fillRect(0, 0, w, h); g.save(); g.beginPath(); g.rect(0, 0, w, y); g.clip(); if (r.slanted) this.flatten(g, c.video, r, pad, long, y); else { g.translate(pad * long, y / 2 - mid); g.scale(k, k); g.rotate(-Math.atan2(B[1] - A[1], B[0] - A[0])); g.drawImage(c.video, -A[0], -A[1]); } g.restore();
    const x = at(r.at); line(g, [[x, 1], [x, y - 1]], seen.found ? GREEN : YELLOW, 2.5); if (!marks) return;
    const cal = this.h.ctl.cal; g.font = '600 12px Inter,system-ui,sans-serif'; g.textAlign = 'center'; for (const [n, t] of [[cal.wheel0, 'closed'], [cal.wheelLock, '80% lock'], [cal.wheelFull, 'open']]) { const x = at(r.reads(n / 100)); line(g, [[x, y - 3], [x, y + 7]], YELLOW, 2); g.fillStyle = '#b4c0d0'; g.fillText(t, Math.min(w - 20, Math.max(22, x)), y + 21); }
  }
  flatten(g, video, r, pad, long, y) { // slice by slice, each moved, turned and stretched to where it belongs, and made as bright as the others
    const n = 80, high = y / 2 / long, edge = (x) => Math.round(x * dpr()) / dpr(), corner = (i, e) => { const u = (1 + 2 * pad) * i / n - pad; return r.place(u, r.mid[0] + (r.mid[1] - r.mid[0]) * u + e * high); }, all = [0, n].flatMap(i => [corner(i, -1), corner(i, 1)]), X = Math.max(0, Math.min(...all.map(p => p[0])) - 4) | 0, Y = Math.max(0, Math.min(...all.map(p => p[1])) - 4) | 0, W = Math.ceil(Math.min(video.videoWidth, Math.max(...all.map(p => p[0])) + 4) - X), H = Math.ceil(Math.min(video.videoHeight, Math.max(...all.map(p => p[1])) + 4) - Y); if (W < 8 || H < 8) return;
    const b = this.copy || (this.copy = document.createElement('canvas')); if (b.width !== W || b.height !== H) { b.width = W; b.height = H; } b.getContext('2d').drawImage(video, X, Y, W, H, 0, 0, W, H);   // that part of the picture once, because it is drawn from many times
    for (let i = 0; i < n; i++) {
      const p = corner(i, -1), q = corner(i + 1, -1), s = corner(i, 1), ax = q[0] - p[0], ay = q[1] - p[1], bx = s[0] - p[0], by = s[1] - p[1], d = ax * by - ay * bx, x0 = i / n * (1 + 2 * pad) * long, wide = (1 + 2 * pad) * long / n, m = [wide * by / d, -y * ay / d, -wide * bx / d, y * ax / d], px = p[0] - X, py = p[1] - Y;
      g.save(); g.beginPath(); g.rect(edge(x0), 0, edge(x0 + wide) - edge(x0), y); g.clip(); g.transform(...m, x0 - m[0] * px - m[2] * py, -m[1] * px - m[3] * py); for (let f = r.light((i + 0.5) / n * (1 + 2 * pad) - pad); f > 0.01; f--) { g.globalAlpha = Math.min(1, f); g.drawImage(b, 0, 0); g.globalCompositeOperation = 'lighter'; } g.restore();
    }
  }
}
