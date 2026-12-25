// A drawn handle for the tests of the window reader: a white body with a window, seen by a pretend camera. Sizes in mm, from photographs of a real handle; nothing here is copied from them.
export const LONG = 85, HOME = 5.1, LOCK_AT = 58.3, OPEN_AT = 82.6;
const S = 6, X0 = -45, X1 = 150, Y0 = -34, Y1 = 34, TW = (X1 - X0) * S, TH = (Y1 - Y0) * S;   // the drawing: S pixels for each mm
let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; }, step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function draw({ button = false }) {
  const T = new Float32Array(TW * TH * 3); for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const x = X0 + (i + 0.5) / S, y = Y0 + (j + 0.5) / S, half = 13 + 5 * step(-30, 40, x) + 5 * step(90, 130, x); let c = [58, 92, 168].map(v => v * (0.9 + 0.12 * Math.sin(x * 2.1) * Math.sin(y * 1.9)));   // a blue drape
    if (x > -28 && Math.abs(y) < half) { const e = 1 - 0.45 * step(0.55, 1, Math.abs(y) / half); c = [240 * e, 238 * e, 236 * e]; const t = 5 + 4.5 * Math.max(0, x) / LONG, d = Math.hypot(x - Math.min(Math.max(x, 0), LONG), y); if (d < t) { const s = 0.86 + 0.1 * (y / t); c = c.map(v => v * s); } if (d < 3.6) c = c.map(v => v * 0.62); if (d < 3) c = [226, 226, 226]; }   // body, trough, rim of the window
    if (Math.abs(x - 47) < 1 && y > 2.6 && y < 3.6) c = [40, 40, 40]; const bx = Math.hypot(x - 96, y); if (bx < 5) c = button && bx > 4 ? [225, 170, 40] : [242, 242, 242]; else if (bx < 5.3) c = [150, 150, 150];   // a small tick, the lock button
    if (Math.abs(x - 124) < 10 && Math.abs(y) < 17) c = [45, 120, 205].map(v => v * (0.8 + 0.25 * Math.sin(y * 0.8))); if (Math.abs(x - 109) < 0.4 && y > -9 && y < 6) c = [70, 70, 75];   // the wheel, the arrow
    T.set(c, (j * TW + i) * 3);
  } return T;
}
const drawn = {}, NOISE = Float32Array.from({ length: 65535 }, rnd); let at = 0;
// a frame of the drawing as a camera sees it. a, b: where the ends of the window are in the picture. marker: mm from the front end
export function shoot({ a, b, marker, w = 640, h = 360, ink = [28, 28, 30], grey = [92, 94, 93], fixed = true, noise = 3, gain = 1, tint = [1, 1, 1], slope = 0, thumb = null, glare = null, button = false, soft = 0.25, crop = null, wide = 2.2, tilt = 0, squash = 1 }) {
  const T = drawn[button] || (drawn[button] = draw({ button })), c = crop || { x: 0, y: 0, w, h, k: 1 }, W = Math.max(1, Math.round(c.w * c.k)), H = Math.max(1, Math.round(c.h * c.k)), data = new Uint8ClampedArray(W * H * 4), dx = (b[0] - a[0]) / LONG, dy = (b[1] - a[1]) / LONG, q = dx * dx + dy * dy, edge = (x, l, r) => Math.min(1, Math.max(0, (x - l) / soft + 0.5)) * Math.min(1, Math.max(0, (r - x) / soft + 0.5));
  const e = noise * 2, row = TW * 3; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const px = c.x + (i + 0.5) / c.k - a[0], py = c.y + (j + 0.5) / c.k - a[1], s = (px * dx + py * dy) / q, y = (py * dx - px * dy) / q / squash, x = tilt ? s / (1 + tilt * (1 - s / LONG)) : s, tx = (x - X0) * S - 0.5, ty = (y - Y0) * S - 0.5, o = (j * W + i) * 4; let r = 70, g = 100, bl = 170;   // tilt: nearer to the camera at one end
    if (tx >= 0 && ty >= 0 && tx < TW - 1 && ty < TH - 1) { const u = tx | 0, v = ty | 0, m = v * row + u * 3, n = m + row, fx = tx - u, fy = ty - v, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy; r = T[m] * A + T[m + 3] * B + T[n] * C + T[n + 3] * D; g = T[m + 1] * A + T[m + 4] * B + T[n + 1] * C + T[n + 4] * D; bl = T[m + 2] * A + T[m + 5] * B + T[n + 2] * C + T[n + 5] * D; }
    const d = Math.abs(y) < 3 ? Math.hypot(x - Math.min(Math.max(x, 0), LONG), y) : 9; if (d < 3) { const inside = Math.min(1, (3 - d) / soft), put = (col, t) => { t *= inside; r += (col[0] - r) * t; g += (col[1] - g) * t; bl += (col[2] - bl) * t; }; put(grey, edge(x, LOCK_AT, LONG)); if (fixed) put([30, 30, 32], edge(x, HOME - 1.1, HOME + 1.1)); put(ink, edge(x, marker - wide / 2, marker + wide / 2)); if (glare) put([255, 255, 255], 0.9 * edge(x, glare - 1.5, glare + 1.5)); }
    if (thumb && Math.hypot((x - thumb[0]) / 16, (y - thumb[1]) / 11) < 1) { r = 205; g = 196; bl = 170; }
    const l = gain * (1 + slope * (px / 300)); at = (at + 3) % NOISE.length; data[o] = r * l * tint[0] + NOISE[at] * e; data[o + 1] = g * l * tint[1] + NOISE[at + 1] * e; data[o + 2] = bl * l * tint[2] + NOISE[at + 2] * e; data[o + 3] = 255;
  } return { data, width: W, height: H, x: c.x, y: c.y, k: c.k };
}
// The same handle as the small camera on the front clip sees it: from above the nose, looking back along the window, with a lamp around its lens. The camera: its place in mm from the front end
// of the window and above its floor, degrees down, and in pixels its f and its picture. bend: how much its lens bends straight lines
export const CLIP = { x: -22, y: 0, z: 46.1, down: 44, roll: 0, f: 1256, w: 1280, h: 960, bend: 0 };
const LIN = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2), OUT = Float32Array.from({ length: 4097 }, (_, i) => 255 * (i / 4096) ** (1 / 2.2)), rad = Math.PI / 180;
export function spot(cam, x, y = 0) { // where a place of the window is in the picture
  const c = Math.cos(cam.down * rad), s = Math.sin(cam.down * rad), dx = x - cam.x, D = dx * c + cam.z * s; let u = (dx * s - cam.z * c) / D, v = (y - cam.y) / D; let k = 1; for (let i = 0; i < 20; i++) k = 1 / (1 + cam.bend * (u * u + v * v) * k * k); u *= k; v *= k;
  const C = Math.cos(cam.roll * rad), S = Math.sin(cam.roll * rad); return [cam.w / 2 + cam.f * (u * C - v * S), cam.h / 2 + cam.f * (u * S + v * C)];
}
const kept = { key: '' };
export function look({ marker, cam = CLIP, ink = [28, 28, 30], grey = [92, 94, 93], fixed = true, noise = 3, lamp = 1, room = 0.03, expo = 1, wide = 2.2, thumb = null, crop = null }) {
  const c = crop || { x: 0, y: 0, w: cam.w, h: cam.h, k: 1 }, W = Math.max(1, Math.round(c.w * c.k)), H = Math.max(1, Math.round(c.h * c.k)), key = JSON.stringify([cam, c, lamp, room, expo]);
  if (kept.key !== key) { // everything but the window stays the same from frame to frame
    const T = drawn[false] || (drawn[false] = draw({})), n = W * H, g = Object.assign(kept, { key, L: new Float32Array(n), X: new Float32Array(n), Y: new Float32Array(n), P: new Float32Array(n), C: new Float32Array(3 * n) }), co = Math.cos(cam.down * rad), si = Math.sin(cam.down * rad), Cr = Math.cos(cam.roll * rad), Sr = Math.sin(cam.roll * rad), r0 = Math.hypot(cam.x, cam.z) ** 3;
    for (let j = 0, i = 0; j < H; j++) for (let q = 0; q < W; q++, i++) {
      const a = (c.x + (q + 0.5) / c.k - cam.w / 2) / cam.f, b = (c.y + (j + 0.5) / c.k - cam.h / 2) / cam.f; let u = a * Cr + b * Sr, v = b * Cr - a * Sr; const k = 1 + cam.bend * (u * u + v * v); u *= k; v *= k;
      const dz = si - u * co; g.X[i] = 1e6; if (dz < 0.02) { g.L[i] = 0.02 * expo; g.C.fill(0.1, 3 * i, 3 * i + 3); continue; } const t = cam.z / dz, x = cam.x + t * (co + u * si), y = cam.y + t * v, r = Math.hypot(x - cam.x, y - cam.y, cam.z); g.X[i] = x; g.Y[i] = y; g.P[i] = t * t / (cam.f * c.k * cam.z); g.L[i] = expo * (lamp * r0 / r ** 3 + room);   // P: how many mm along the window one pixel is
      const tx = Math.floor((x - X0) * S), ty = Math.floor((y - Y0) * S); if (tx >= 0 && ty >= 0 && tx < TW && ty < TH) for (let e = 0; e < 3; e++) g.C[3 * i + e] = LIN[Math.min(255, T[3 * (ty * TW + tx) + e]) | 0]; else { g.C[3 * i] = 0.05; g.C[3 * i + 1] = 0.12; g.C[3 * i + 2] = 0.35; }
    }
  }
  const data = new Uint8ClampedArray(W * H * 4), { L, X, Y, P, C } = kept, e = noise * 2, lin = (q) => q.map(v => LIN[v]), I = lin(ink), G = lin(grey), F = lin([30, 30, 32]), Th = lin([205, 150, 125]), edge = (x, l, r, w) => Math.min(1, Math.max(0, (x - l) / w + 0.5)) * Math.min(1, Math.max(0, (r - x) / w + 0.5));
  for (let i = 0, o = 0; i < L.length; i++, o += 4) {
    let r = C[3 * i], g = C[3 * i + 1], b = C[3 * i + 2]; const x = X[i], y = Y[i];
    if (x > -4 && x < LONG + 4 && Math.abs(y) < 3.5) { const d = Math.hypot(x - Math.min(Math.max(x, 0), LONG), y), w = Math.max(0.25, P[i]); if (d < 3) { const inside = Math.min(1, (3 - d) / 0.25), put = (q, t) => { t *= inside; r += (q[0] - r) * t; g += (q[1] - g) * t; b += (q[2] - b) * t; }; put(G, edge(x, LOCK_AT, LONG, w)); if (fixed) put(F, edge(x, HOME - 1.1, HOME + 1.1, w)); put(I, edge(x, marker - wide / 2, marker + wide / 2, w)); } }
    if (thumb && Math.hypot((x - thumb[0]) / 16, (y - thumb[1]) / 11) < 1) { r = Th[0]; g = Th[1]; b = Th[2]; }
    at = (at + 3) % NOISE.length; const l = L[i] * 4096; data[o] = OUT[Math.min(4096, r * l | 0)] + NOISE[at] * e; data[o + 1] = OUT[Math.min(4096, g * l | 0)] + NOISE[at + 1] * e; data[o + 2] = OUT[Math.min(4096, b * l | 0)] + NOISE[at + 2] * e; data[o + 3] = 255;
  } return { data, width: W, height: H, x: c.x, y: c.y, k: c.k };
}
