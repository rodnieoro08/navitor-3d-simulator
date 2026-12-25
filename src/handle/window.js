// Finds the marker in the deployment window of the handle, in a camera picture. Only arithmetic on pixels: no browser, so the tests can run it.
//   const r = new WindowReader();
//   r.start(frame, front, back, marker)   the two ends of the window, [x, y] in the picture, as tapped. The wheel should be all the way back, or else tap the marker too
//   r.read(frame, dt)             { found, at, mm, ends, why }   at: the middle of the marker, 0 at the front end of the window and 1 at the end beside the wheel. mm: the same in mm
//                                 why: '' | 'lost' (the handle is not where it was) | 'covered' (something is in front of the window). Then `at` is the last good value
//   r.wants(w, h)                 { x, y, w, h, k }: the part of a w by h picture that the next frame has to show, and how much to shrink it
// A frame is { data, width, height, x, y, k }: RGBA pixels, where in the picture its corner is, and its pixels per picture pixel.
//
// Two steps for each frame. (1) Follow the handle: small patches at both ends of the window are looked for near where they were, so the hand may move. (2) Read the
// strip between them and compare it with what the empty window looks like there. That is learned while the marker travels, so a grey zone, marks or a lamp's
// reflection are no trouble, and the marker may be black or blue. The border of the grey zone, where the marker stands at the lock, is a landmark: it shows how far the
// window leans to or from the camera, and it holds the reading at the lock however the hand moves.
// A camera that looks along the window, like the one on the front clip, sees its far end small and, with its own lamp, dark. Where the border of the grey zone lies in the
// first picture tells how slanted the view is. From then on every place is looked up as if the window lay flat and evenly lit before the camera.
export const LONG = 85, CLOSED = 5.1, LOCK = 58.3, OPEN = 82.4;   // mm from the front end of the window: its length, and where the marker stands. From photographs, not yet measured on a real handle
const N = 320, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;
const HALF = 0.035, WIDE = 0.026, FRONT = CLOSED / LONG;               // of the window's length: half its height, the marker's width, and where the marker stands when closed. From photographs
const PATCH = [[-0.12, 0.1], [0.84, 1.03]], TALL = 0.11;      // the two patches, along and across. The thumb rests on the lock button, just past the second one
const GOOD = 0.5, SURE = 0.45;                                // how alike a patch must be to count as found, and how much like the marker a place must look
const median = (a) => { if (!a.length) return 1; a.sort((x, y) => x - y); return a[a.length >> 1]; };

// the picture in grey, at full, half and quarter size
function shrink(f) {
  const { data, width: w, height: h } = f, g = new Float32Array(w * h); for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.3 * data[j] + 0.59 * data[j + 1] + 0.11 * data[j + 2];
  const L = [{ g, w, h }]; for (let n = 1; n < 3; n++) { const a = L[n - 1], W = a.w >> 1, H = a.h >> 1, b = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 2 * y * a.w + 2 * x; b[y * W + x] = (a.g[i] + a.g[i + 1] + a.g[i + a.w] + a.g[i + a.w + 1]) / 4; } L.push({ g: b, w: W, h: H }); } return L;
}
export class WindowReader {
  constructor() { this.ready = false; }

  // ---------------------------------------------------------------- where things are: u runs along the window from 0 to 1, v across it, both in window lengths
  flat(u, v) { const { k, m } = this.bend, z = 1 - u + k * u; return [k * u / z, m * v / z]; }   // on the straight line between the two ends in the picture. k: how much further away the end beside the wheel is, m: how much larger the front end looks across
  place(u, v, p = this.pose) { [u, v] = this.flat(u, v); const dx = p.b[0] - p.a[0], dy = p.b[1] - p.a[1]; return [p.a[0] + u * dx - v * dy, p.a[1] + u * dy + v * dx]; }
  along([x, y]) { const { a, b } = this.pose, dx = b[0] - a[0], dy = b[1] - a[1], s = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1); return clamp(s / (this.bend.k * (1 - s) + s), 0.03, 0.97); }
  get ends() { return [this.pose.a, this.pose.b]; }
  get slanted() { return this.bend.k !== 1; }
  light(u) { return this.shade ? this.shade[clamp(Math.round(u * N), 0, N - 1)] : 1; }   // how much brighter that place would have to be to look like the others
  get fine() { return 340 * Math.sqrt(Math.max(this.bend.k, 1 / this.bend.k)); }   // pixels wanted along the window: more when its far end is small
  lies(s) { return this.lean * s / (1 - s + this.lean * s); }   // where along the window a reading s is now: the hand leans it a little
  seat(s, v = 0) { return this.place(this.lies(s), v); }        // and where in the picture
  reads(mm) { const [a, b, c] = this.map; return (mm - b) / (a - c * mm); }
  size(p = this.pose) { return Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1]); }
  wants(w, h) {
    if (!this.ready || this.miss > 2) return { x: 0, y: 0, w, h, k: this.ready ? Math.min(1, 250 / this.size(), 1280 / w) : Math.min(1, 1280 / w) };
    const { a, b } = this.pose, m = this.size() * 0.4, x = clamp(Math.min(a[0], b[0]) - m, 0, w - 8), y = clamp(Math.min(a[1], b[1]) - m, 0, h - 8); return { x, y, w: clamp(Math.max(a[0], b[0]) + m, x + 8, w) - x, h: clamp(Math.max(a[1], b[1]) + m, y + 8, h) - y, k: Math.min(1, this.fine / this.size()) };
  }

  // ---------------------------------------------------------------- start: remember the patches and the empty window
  start(frame, front, back, marker = null) {
    this.pose = { a: [...front], b: [...back] }; this.bend = { k: 1, m: 1 }; this.shade = null; this.lean = 1; this.held = false; this.pull = 0; this.long = this.size(); this.ready = false; this.miss = 0; this.jump = 0; this.turn = 0; this.last = null; if (this.size() * frame.k < 60) return false;   // too small to read. Further on: no dark mark and no grey zone, so that was not the window
    const rough = Array.from({ length: N }, (_, i) => [-0.4, 0, 0.4].reduce((s, t) => { const c = this.colour(frame, (i + 0.5) / N, t * HALF); return s + c[0] + c[1] + c[2]; }, 0) / 9), step = (e) => (e ? e.step : 0); this.white = Math.max(median(rough.slice()), 20);
    const zone = this.zone(i => rough[i]), turned = zone ? null : this.zone(i => rough[N - 1 - i]); if (zone ? false : turned ? true : step(this.border(i => rough[N - 1 - i])) > step(this.border(i => rough[i]))) this.pose = { a: [...back], b: [...front] };   // tapped the other way round: the grey zone is at the wheel
    this.slant(zone || turned, frame); const pic = shrink(frame), dark = this.darkest(frame, 0.01, 0.15), far = this.darkest(frame, 0.8, 0.9); this.mid = [dark.v, far.ok ? far.v : dark.v]; this.half = [dark.ok ? dark.half : HALF, far.ok ? far.half : dark.ok ? dark.half : HALF];
    let P = this.strip(frame); if (this.slanted) { this.lamp(P); P = this.strip(frame); } const lum = (i) => (P[3 * i] + P[3 * i + 1] + P[3 * i + 2]) / 3, white = median(Array.from({ length: 150 }, (_, i) => lum(40 + i))), pure = [0, 1, 2].map(k => median(Array.from({ length: 150 }, (_, i) => P[3 * (40 + i) + k]))), unlike = (i) => (Math.abs(P[3 * i] - pure[0]) + Math.abs(P[3 * i + 1] - pure[1]) + Math.abs(P[3 * i + 2] - pure[2])) / 3; this.white = Math.max(white, 20);   // unlike the white of the window: a blue marker is hardly darker
    // the marker's colour and width, where it stands when closed
    let c = Math.round((dark.ok ? dark.u : FRONT) * N); this.ink = [0, 1, 2].map(k => 0.15 * this.white); this.wide = WIDE;
    if (unlike(c) > 0.25 * this.white) { const half = unlike(c) / 2; let i = c, j = c; while (i > 1 && unlike(i - 1) > half) i--; while (j < N - 2 && unlike(j + 1) > half) j++; if (j - i < 0.09 * N) { this.wide = clamp((j - i + 1) / N, 0.015, 0.045); c = (i + j) / 2; } const m = Math.round(c); this.ink = [0, 1, 2].map(k => (P[3 * m + k - 3] + P[3 * m + k] + P[3 * m + k + 3]) / 3); }
    this.home = this.at = c / N; this.empty = P; this.known = new Uint8Array(N).fill(1); this.clean = false; const under = (x) => Array.from({ length: N }, (_, i) => i).filter(i => Math.abs((i + 0.5) / N - x) < 0.9 * this.wide), other = marker ? this.along(marker) : this.second(unlike);
    if (other) { this.at = other; if (marker) { const m = Math.round(other * N - 0.5); this.ink = [0, 1, 2].map(k => P[3 * m + k]); } const I = under(other), a = I[0] - 2, b = I[I.length - 1] + 2; for (const i of I) for (let k = 0; k < 3; k++) P[3 * i + k] = mix(P[3 * a + k], P[3 * b + k], (i - a) / (b - a)); }   // a second dark band: the wheel was not all the way back, and it is white under the marker
    else for (const i of under(this.home)) this.known[i] = 0;   // nobody has seen yet what is under it
    this.edge = this.border(lum); if (!this.edge && !dark.ok) return false; this.scale(); this.learn(pic, frame); this.ready = true; this.alone = 0; return true;
  }
  zone(lum) { // where along the line between the ends the grey zone begins, however slanted the view. It reaches to the end of the window: that tells it from the marker
    let best = 0.8, at = null; const side = (i, d) => median(Array.from({ length: 12 }, (_, j) => lum(clamp(i + d * (3 + j), 0, N - 1)))); for (let i = Math.round(0.4 * N); i < 0.93 * N; i++) { const a = side(i, -1), b = side(i, 1), h = (a + b) / 2; if (!(b < best * a && a > 20)) continue; let light = 0, n = 0; for (let j = i + 4; j < 0.985 * N; j++) { n++; if (lum(j) > h) light++; } if (light < 0.08 * n) { best = b / a; at = { i, h }; } }
    if (!at) return null; let i = at.i - 6; while (i < at.i + 6 && lum(i + 1) > at.h) i++; return (i + 0.5 + clamp((lum(i) - at.h) / (lum(i) - lum(i + 1) || 1), 0, 1)) / N;
  }
  slant(s, frame) { // the border always stands at the same place of the window, so where it is seen tells the slant. Only a clear slant is used: a small one is left to the three landmarks in scale()
    if (!s) return; const T = LOCK / LONG, k = s * (1 - T) / (T * (1 - s)); if (k < 1.5 && k > 0.67) return;
    const odd = () => { const a = this.darkest(frame, 0.01, 0.15), b = this.darkest(frame, 0.8, 0.9); return a.ok && b.ok ? Math.abs(Math.log(a.half / b.half)) : null; }, before = odd(); this.bend = { k, m: k > 1 ? 1 + 1.07 * (k - 1) : 1 + 0.07 * (1 / k - 1) }; const after = odd();
    if (before !== null && after !== null && before < after) this.bend = { k: 1, m: 1 };   // the window is as high at one end as at the other: if it looked more so before, that was not the border
  }
  lamp(P) { // how the light falls off along the window. The white floor shows it up to the grey zone, and there it goes on in the same way
    const lum = (i) => (P[3 * i] + P[3 * i + 1] + P[3 * i + 2]) / 3, U = [0.13, 0.2, 0.27, 0.34, 0.41, 0.48, 0.55, 0.62, 0.655], V = U.map(u => Math.log(Math.max(4, median(Array.from({ length: 13 }, (_, j) => lum(Math.round(u * N) - 6 + j)))))); for (let i = 1; i < U.length - 1; i++) if (V[i] < Math.min(V[i - 1], V[i + 1]) - 0.15) V[i] = (V[i - 1] + V[i + 1]) / 2;   // the marker stood there
    const n = U.length, a = (V[2] - V[0]) / (U[2] - U[0]), b = (V[n - 1] - V[n - 5]) / (U[n - 1] - U[n - 5]), at = (u) => { if (u <= U[0]) return V[0] + a * (u - U[0]); if (u >= U[n - 1]) return V[n - 1] + b * (u - U[n - 1]); let i = 0; while (u > U[i + 1]) i++; return mix(V[i], V[i + 1], (u - U[i]) / (U[i + 1] - U[i])); }, white = V[1]; this.shade = Float32Array.from({ length: N }, (_, i) => clamp(Math.exp(white - at((i + 0.5) / N)), 0.2, 6));
  }
  // the darkest spot of the marker's size with its u in a range, and how far it reaches across: that shows where the middle of the window really is, if a tap was off
  darkest(frame, u0, u1) {
    const S = 0.004, V = 0.09, nu = Math.round((u1 - u0) / S) + 1, nv = Math.round(2 * V / S) + 1, g = new Float32Array(nu * nv); for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const c = this.colour(frame, u0 + i * S, -V + j * S); g[j * nu + i] = (c[0] + c[1] + c[2]) / 3; }
    let best = 1e9, bu = 0, bv = 0; for (let j = 12; j < nv - 12; j++) for (let i = 2; i < nu - 2; i++) { let s = 0; for (let y = -4; y <= 4; y++) for (let x = -2; x <= 2; x++) s += g[(j + y) * nu + i + x]; if (s < best) { best = s; bu = i; bv = j; } } best /= 45;
    const col = (j) => (g[j * nu + bu - 1] + g[j * nu + bu] + g[j * nu + bu + 1]) / 3, out = median([0, 1, 2, 3, 4, 5].flatMap(j => [col(j), col(nv - 1 - j)])), half = (best + out) / 2; let a = bv, b = bv; while (a > 0 && col(a - 1) < half) a--; while (b < nv - 1 && col(b + 1) < half) b++;
    const tall = (b - a + 1) * S / 2; return { ok: best < 0.85 * out && tall > 0.012 && tall < 0.06, u: u0 + bu * S, v: -V + (a + b) / 2 * S, half: tall };
  }
  second(unlike) { // a narrow band of another colour in the white part of the window
    const w = Math.max(2, Math.round(this.wide * N)), mean = (i) => { let s = 0; for (let j = 0; j < w; j++) s += unlike(i + j); return s / w; }; let best = 0.25 * this.white, at = null; for (let i = Math.round(0.11 * N); i < 0.64 * N; i++) { const d = mean(i) - Math.max(mean(i - Math.round(1.5 * w)), mean(i + Math.round(1.5 * w))); if (d > best) { best = d; at = (i + w / 2) / N; } } return at;
  }

  border(lum) { // where the white of the window ends and its grey zone begins. On some handles that zone is light, but its step stays: the marker is only a narrow band
    const side = (i, d) => median(Array.from({ length: 16 }, (_, j) => lum(clamp(i + d * (3 + j), 0, N - 1)))); let e = { step: 0.07 * this.white }; for (let i = Math.round(0.55 * N); i < 0.82 * N; i++) { const a = side(i, -1), b = side(i, 1); if (a - b > e.step) e = { step: a - b, half: (a + b) / 2, i }; }
    if (!e.half) return null; let i = e.i - 6; while (i < e.i + 6 && lum(i + 1) > e.half) i++; return { step: e.step, half: e.half, u: (i + 0.5 + clamp((lum(i) - e.half) / (lum(i) - lum(i + 1) || 1), 0, 1)) / N };
  }
  scale() { // from the reading to mm. Three landmarks are enough, also when the camera looks at the window from an angle: closed, the border of the grey zone, and the end beside the wheel
    const h = this.home, line = (LONG - CLOSED) / (1 - h); this.map = [line, CLOSED - line * h, 0]; if (!this.edge) return;
    const e = this.edge.u, p = (LOCK - CLOSED) / (e - h), P = (LOCK * e - CLOSED * h) / (e - h), Q = (LONG - CLOSED * h) / (1 - h), c = (line - p) / (P - Q), a = p + c * P; if (Math.abs(c) < 0.8 && a > 0) this.map = [a, CLOSED * (c * h + 1) - a * h, c];
  }
  mm(u) { const [a, b, c] = this.map; return mix((a * u + b) / (c * u + 1), LOCK, this.pull); }

  // ---------------------------------------------------------------- follow the handle
  over(u, v, x) { return Math.abs(v - this.mid[u > 0.5 ? 1 : 0]) < 0.05 && Math.abs(u - x) < 0.9 * this.wide; }   // under the marker, if that stands at x
  learn(pic, frame) { // the patches as they look now. What the marker covers is left out, because it will move, and so is what lies outside the picture
    const list = (A, n) => Float32Array.from(A, p => p[n]), columns = (A) => ({ U: list(A, 0), V: list(A, 1), X: list(A, 2), Y: list(A, 3) });   // where in the window, and where that lies in the picture
    this.patches = PATCH.map(([u0, u1]) => pic.map((L, n) => {
      const s = 2 ** n / Math.min(340, this.size() * frame.k), all = []; for (let v = -TALL; v <= TALL; v += s) for (let u = u0; u <= u1; u += s) if (!this.over(u, v, this.at) && (this.clean || !this.over(u, v, this.home))) all.push([u, v, ...this.flat(u, v)]);
      const p = this.base(L, n, columns(all), frame), seen = all.map((q, i) => [...q, p.get(i, 0, 0)]).filter(q => q[4] >= 0), T = list(seen, 4); let m = 0, q = 0; for (const t of T) m += t / T.length; for (let i = 0; i < T.length; i++) { T[i] -= m; q += T[i] * T[i]; } q = Math.sqrt(q) || 1; return { ...columns(seen), T: T.map(t => t / q) };
    }));
  }
  base(L, n, { U, V, X, Y }, f, pose = this.pose) { // where a patch lies in this picture; get(i, x, y) reads it, moved by whole pixels
    const c = U.length, I = new Int32Array(c), J = new Int32Array(c), A = new Float32Array(c), B = new Float32Array(c), z = f.k / 2 ** n, dx = (pose.b[0] - pose.a[0]) * z, dy = (pose.b[1] - pose.a[1]) * z, ox = (pose.a[0] - f.x) * z - 0.5, oy = (pose.a[1] - f.y) * z - 0.5; for (let i = 0; i < c; i++) { const x = ox + X[i] * dx - Y[i] * dy, y = oy + X[i] * dy + Y[i] * dx; I[i] = Math.floor(x); J[i] = Math.floor(y); A[i] = x - I[i]; B[i] = y - J[i]; }
    const { g, w, h } = L, skip = new Uint8Array(c); for (let i = 0; i < c; i++) if (this.over(U[i], V[i], this.at)) skip[i] = 1; return { skip, get(i, sx, sy) { const x = I[i] + sx, y = J[i] + sy; if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return -1; const o = y * w + x, a = A[i], b = B[i]; return (g[o] * (1 - a) + g[o + 1] * a) * (1 - b) + (g[o + w] * (1 - a) + g[o + w + 1] * a) * b; } };
  }
  alike(p, T, sx, sy, skip = 1) { // from -1 to 1, whatever the light
    let n = 0, s = 0, q = 0, c = 0, t = 0, tt = 0; for (let i = 0; i < T.length; i += skip) { if (p.skip[i]) continue; const v = p.get(i, sx, sy); if (v < 0) continue; const k = T[i]; n++; s += v; q += v * v; c += v * k; t += k; tt += k * k; } if (n * skip < 0.6 * T.length) return -1; const d = (q - s * s / n) * (tt - t * t / n); return d > 1e-6 ? (c - s * t / n) / Math.sqrt(d) : 0;
  }
  best(p, T, R, step = 1, skip = 1) { let s = -2, x = 0, y = 0; for (let j = -R; j <= R; j += step) for (let i = -R; i <= R; i += step) { const v = p.reduce ? p.reduce((a, q, n) => a + this.alike(q, T[n], i, j, skip), 0) / p.length : this.alike(p, T, i, j, skip); if (v > s) { s = v; x = i; y = j; } } return { s, x, y }; }
  follow(pic, frame) {
    const again = this.miss > 2; let pose = again ? this.search(pic, frame) : this.pose, r; if (!pose) return false; r = this.settle(pic, frame, pose, again); const sum = (q) => q.top[0] + q.top[1];
    if (again) for (const f of [0.9, 1.11]) for (let i = 0; i < 3; i++) { const [x, y] = [0, 1].map(k => (r.pose.a[k] + r.pose.b[k]) / 2), z = (p) => [x + (p[0] - x) * f, y + (p[1] - y) * f], t = this.settle(pic, frame, { a: z(r.pose.a), b: z(r.pose.b) }, true); if (sum(t) < sum(r) + 0.02) break; r = t; }   // found, but is it that size?
    this.like = Math.max(...r.top); const least = Math.min(...r.top), one = least < GOOD; this.alone = one ? this.alone + 1 : 0; if (this.like < GOOD || this.alone > 30 || again && least < 0.65) return false; this.pose = r.pose; if (!one) this.long = again ? this.size() : mix(this.long, this.size(), 0.2); return true;
  }
  settle(pic, frame, pose, again) {
    const k = frame.k, z = this.patches, long = again ? this.size(pose) : this.long; let top;
    const look = (n) => z.map(q => this.base(pic[n], n, q[n], frame, pose)), move = (a, b, m) => { pose = { a: [pose.a[0] + a[0] * m, pose.a[1] + a[1] * m], b: [pose.b[0] + b[0] * m, pose.b[1] + b[1] * m] }; };
    // both ends together: nearby, or further away if that is no match, because a hand can be quick
    { const p = look(2), T = z.map(q => q[2].T), far = Math.max(4, Math.ceil(0.15 * this.size(pose) * k / 4)); let j = this.best(p, T, 3); if (j.s < 0.8 || Math.max(Math.abs(j.x), Math.abs(j.y)) === 3) j = this.best(p, T, far); move([j.x, j.y], [j.x, j.y], 4 / k); }
    // then each end by itself. Along the window there may be little to hold on to, so its length may change only slowly unless the picture clearly says so
    for (const [n, R] of again ? [[2, 4], [1, 4], [0, 2]] : [[1, 4], [0, 2]]) {
      const m = 2 ** n / k, W = 2 * R + 1, S = look(n).map((p, e) => { const s = new Float32Array(W * W); for (let i = 0; i < s.length; i++) s[i] = this.alike(p, z[e][n].T, i % W - R, (i / W | 0) - R); return s; }), size = this.size(pose), ux = (pose.b[0] - pose.a[0]) / size, uy = (pose.b[1] - pose.a[1]) / size, stiff = (dx, dy) => (again ? 2 : 40) * ((size + (dx * ux + dy * uy) * m) / long - 1) ** 2;
      top = S.map(s => Math.max(...s)); const at = (i) => [i % W - R, (i / W | 0) - R]; if (Math.min(...top) < GOOD) { const e = top[0] > top[1] ? 0 : 1, d = at(S[e].indexOf(top[e])); move(d, d, m); continue; }   // a hand covers one end: it goes with the other one
      const near = S.map((s, e) => Array.from(s.keys()).filter(i => s[i] > top[e] - 0.15)); let best = -9, a, b; for (const i of near[0]) { const [x, y] = at(i); for (const j of near[1]) { const [X, Y] = at(j), v = S[0][i] + S[1][j] - stiff(X - x, Y - y); if (v > best) { best = v; a = i; b = j; } } }
      const A = at(a), B = at(b); if (n) { move(A, B, m); continue; }
      const fine = (s, i, [x, y], f) => { if (Math.abs(x) === R || Math.abs(y) === R) return [x, y]; const c = s[i] - f(x, y), g = (l, r) => { const d = l - 2 * c + r; return d < -1e-9 ? clamp((l - r) / (2 * d), -0.5, 0.5) : 0; }; return [x + g(s[i - 1] - f(x - 1, y), s[i + 1] - f(x + 1, y)), y + g(s[i - W] - f(x, y - 1), s[i + W] - f(x, y + 1))]; }; move(fine(S[0], a, A, (x, y) => stiff(B[0] - x, B[1] - y)), fine(S[1], b, B, (x, y) => stiff(x - A[0], y - A[1])), m);
    }
    return { pose, top };
  }
  search(pic, frame) { // the handle has gone from where it was: look over the whole picture, at another angle or size each time
    const n = this.turn % 13, size = [1, 0.85, 1.18][(this.turn++ / 13 | 0) % 3], a = (n % 2 ? 1 : -1) * ((n + 1) >> 1) * 6 / 57.3, { a: A, b: B } = this.pose, m = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], h = [(B[0] - A[0]) / 2 * size, (B[1] - A[1]) / 2 * size], c = Math.cos(a), s = Math.sin(a), d = [h[0] * c - h[1] * s, h[0] * s + h[1] * c], L = pic[2], z = 4 / frame.k, mid = [frame.x + L.w * z / 2, frame.y + L.h * z / 2], pose = { a: [mid[0] - d[0], mid[1] - d[1]], b: [mid[0] + d[0], mid[1] + d[1]] };
    const p = this.patches.map(q => this.base(L, 2, q[2], frame, pose)), T = this.patches.map(q => q[2].T); let best = { s: -1 }; for (let y = -(L.h >> 1); y <= L.h >> 1; y += 2) for (let x = -(L.w >> 1); x <= L.w >> 1; x += 2) { const a = this.alike(p[0], T[0], x, y, 3); if (a < 0.35) continue; const b = this.alike(p[1], T[1], x, y, 3); if (b > 0.35 && a + b > 2 * best.s) best = { s: (a + b) / 2, x, y }; }
    return best.s < 0.5 ? null : { a: [pose.a[0] + best.x * z, pose.a[1] + best.y * z], b: [pose.b[0] + best.x * z, pose.b[1] + best.y * z] };
  }

  // ---------------------------------------------------------------- read the window
  colour(f, u, v) { const [X, Y] = this.place(u, v), x = clamp((X - f.x) * f.k - 0.5, 0, f.width - 1.001), y = clamp((Y - f.y) * f.k - 0.5, 0, f.height - 1.001), i = x | 0, j = y | 0, a = x - i, b = y - j, o = (j * f.width + i) * 4, w = f.width * 4, d = f.data, r = [0, 0, 0]; for (let c = 0; c < 3; c++) r[c] = (d[o + c] * (1 - a) + d[o + 4 + c] * a) * (1 - b) + (d[o + w + c] * (1 - a) + d[o + w + 4 + c] * a) * b; return r; }
  strip(f) { // the colours along the window, as they would lie if the camera still stood where it did at the start
    const P = new Float32Array(N * 3); for (let i = 0; i < N; i++) { const u = this.lies((i + 0.5) / N), m = mix(this.mid[0], this.mid[1], u), h = mix(this.half[0], this.half[1], u); for (const t of [-0.5, -0.25, 0, 0.25, 0.5]) { const c = this.colour(f, u, m + t * h); for (let k = 0; k < 3; k++) P[3 * i + k] += c[k] / 5; } if (this.shade) for (let k = 0; k < 3; k++) P[3 * i + k] *= this.shade[i]; } return P; }
  leaning(P, x, dt) { // with the marker at x: is the border of the grey zone still where it was? At the lock the marker stands on it and hides it
    const b = this.edge; if (!b) return; const lum = (i) => (P[3 * i] + P[3 * i + 1] + P[3 * i + 2]) / 3, c = Math.round(b.u * N), R = Math.round(0.05 * N), off = Math.abs(x - b.u); let l = null, r = null;
    for (let i = c - R; i <= c + R; i++) { if (Math.abs((i + 0.5) / N - x) < 0.7 * this.wide) continue; if (lum(i) > b.half) l = i; else if (r === null) r = i; }
    if (l !== null && r !== null && l < r) { const e = r - l === 1 ? l + 0.5 + (lum(l) - b.half) / (lum(l) - lum(r)) : clamp(b.u * N, l + 0.5, r + 0.5), q = e / (N - e) / (b.u / (1 - b.u)); this.lean = clamp(this.lean * q ** 0.3, 0.55, 1.8); this.held = r - l > 1 || this.held && off < 0.95 * this.wide; } else this.held = false;
    this.pull = clamp(this.held ? this.pull + dt : Math.min(this.pull - dt, 1.95 - off / this.wide), 0, 1);   // on the border: then it is at the lock, whatever the hand does meanwhile. A marker's width further on it is let go
  }
  read(frame, dt = 1 / 30) {
    if (!this.ready) return { found: false, at: 0, mm: CLOSED, ends: null, why: 'lost' }; const no = (why) => ({ found: false, at: this.at, mm: this.mm(this.at), ends: this.ends, why }), pic = shrink(frame), was = this.pose, again = this.miss > 2;
    if (!this.follow(pic, frame)) { this.miss++; this.alone = 0; return no('lost'); }
    const P = this.strip(frame), E = this.empty, K = this.known, w = this.wide, ink = this.ink, off = (i, r) => Math.abs((i + 0.5) / N - this.at) > r * w;
    for (let c = 0; c < 3; c++) { // lighter or darker as a whole. In a slanted view also more at one end than at the other, because the lamp of the camera may be switched on or off
      const r = [], q = []; for (let i = 8; i < 0.66 * N; i++) if (K[i] && off(i, 1.2) && E[3 * i + c] > 0.4 * this.white) (this.slanted && i > 0.34 * N ? q : r).push(P[3 * i + c] / E[3 * i + c]); const n = Math.min(r.length, q.length) > 24 ? 1 : 0, a = clamp(median(n || !q.length ? r : r.concat(q)), 0.2, 5), t = n ? Math.log(clamp(median(q), 0.2, 5) / a) / (0.32 * N) : 0; for (let i = 0; i < N; i++) P[3 * i + c] /= a * Math.exp(t * (Math.min(i, 0.75 * N) - 0.18 * N)); }
    // how much more each place looks like the marker than like the empty window, and how much that could be at most
    const far = (i, q, o) => Math.abs(P[3 * i] - q[o]) + Math.abs(P[3 * i + 1] - q[o + 1]) + Math.abs(P[3 * i + 2] - q[o + 2]), S = new Float32Array(N), M = new Float32Array(N), sum = new Float32Array(N + 1), unsure = 0.6 * this.white;
    for (let i = 0; i < N; i++) { const m = far(i, ink, 0); S[i] = K[i] ? far(i, E, 3 * i) - m : Math.min(0, unsure - m); M[i] = K[i] ? Math.abs(E[3 * i] - ink[0]) + Math.abs(E[3 * i + 1] - ink[1]) + Math.abs(E[3 * i + 2] - ink[2]) : 0; sum[i + 1] = sum[i] + S[i]; }
    const at = (x) => { const t = clamp(x * N, 0, N), i = Math.min(N - 1, t | 0); return sum[i] + (sum[i + 1] - sum[i]) * (t - i); }; let best = -1e9, x = 0, like = 0; for (let t = w / 2; t <= 1 - w / 2; t += 0.5 / N) { const s = at(t + w / 2) - at(t - w / 2) - 0.2 * this.white * w * N * Math.abs(t - this.at); if (s > best) { best = s; x = t; } } best = at(x + w / 2) - at(x - w / 2);
    // its two edges, between two samples, give the middle and the width: seen at a slant it looks narrower at the far end
    const home = Math.abs(x - this.home) < 1.6 * w, sm = (i) => (S[Math.max(0, i - 1)] + S[i] + S[Math.min(N - 1, i + 1)]) / 3; let c = clamp(Math.round(x * N - 0.5), 1, N - 2); for (let i = Math.max(1, Math.round((x - w / 2) * N)), top = -1e9; i < Math.min(N - 1, (x + w / 2) * N); i++) if (sm(i) > top) { top = sm(i); c = i; }
    let l = c, r = c; while (l > 0 && sm(l - 1) > 0) l--; while (r < N - 1 && sm(r + 1) > 0) r++; const cross = (i, d) => { const a = sm(i), b = i + d < 0 || i + d >= N ? -a : sm(i + d); return i + 0.5 + d * a / (a - b || 1); }, xl = cross(l, -1) / N, xr = cross(r, 1) / N, wide = xr - xl; { let a = 0, b = 0; for (let i = l; i <= r; i++) { a += S[i]; b += M[i]; } like = b > 0.1 * this.white * (r - l + 1) ? a / b : 0; }
    if (x < this.home + 2.2 * w) { // here it runs into the dark mark at the front of the window, so only its edge toward the wheel counts
      const dark = (i) => { const o = 3 * i, k = (ink[0] + ink[1] + ink[2]) / 3; return ((P[o] + P[o + 1] + P[o + 2]) / 3 - k) / (this.white - k); }; let i = Math.round(x * N - 0.5); while (i < N - 2 && dark(i + 1) < 0.5) i++; const a = dark(i), b = dark(i + 1); if (a < 0.5) x = Math.max((i + 0.5 + (0.5 - a) / (b - a || 1)) / N - w / 2, this.home - 0.5 * w);
    } else if (like > SURE && wide > 0.35 * w && wide < 1.8 * w) { const b = this.edge && Math.abs(x - this.edge.u) < 1.7 * w; x = b ? xl + w / 2 : (xl + xr) / 2; if (!b && like > 0.6 && xl > 0.01 && xr < 0.985) this.wide = clamp(mix(w, wide, 0.2), 0.008, 0.06); } else like = 0;   // at the grey border only its white side is sure
    const W = Math.max(3, Math.round(w * N)); let wrong = 0, n = 0, run = 0, odd = 0; const e = (i) => i >= 0 && K[i] && Math.abs((i + 0.5) / N - x) > 1.2 * w ? Math.min(far(i, E, 3 * i), 2 * this.white) : 0; for (let i = 0; i < N; i++) { const v = e(i); if (v) { wrong += Math.min(v, this.white); n++; } run += v - e(i - W); odd = Math.max(odd, run / W); } wrong /= 3 * this.white * (n || 1); this.sure = like; this.wrong = wrong; this.odd = odd / this.white;
    if (again && wrong > 0.07) { this.pose = was; this.miss++; return no('lost'); } this.miss = 0;   // that was not the handle
    if (wrong > 0.14 || !(like > SURE || home && best > -0.25 * this.white * w * N && (this.at < this.home + 3 * w || this.odd < 0.25))) { this.jump = 0; return no('covered'); }
    const leap = this.last && Math.abs(x - this.at) > 0.03 + 0.2 * dt; if (leap && this.jump++ < 4) return no(''); this.jump = 0;   // the marker cannot jump: believe it only if it stays there
    this.at = this.last && !leap ? mix(this.at, x, 0.7) : x; this.last = true;
    if (like > 0.6 || home) { for (let i = 0; i < N; i++) if (Math.abs((i + 0.5) / N - x) > 1.4 * w) { const a = K[i] ? 0.04 : 1; K[i] = 1; for (let c = 0; c < 3; c++) E[3 * i + c] += a * (P[3 * i + c] - E[3 * i + c]); } if (like > 0.6 && x > 0.12 && x < 0.62) { const m = Math.round(x * N - 0.5); for (let c = 0; c < 3; c++) ink[c] += 0.05 * (P[3 * m + c] - ink[c]); } }
    if (!this.clean && x > 0.2 && this.like > 0.7) { this.clean = true; this.learn(pic, frame); }   // the front end of the window can now be seen without the marker
    this.leaning(P, x, dt); return { found: true, at: this.at, mm: this.mm(this.at), ends: this.ends, why: '' };
  }
}
