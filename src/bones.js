// Bones for the X-ray view. Each bone is described as a signed distance function (rounded cones, spheres and sheets blended together) and turned into ONE closed
// surface, so parts that overlap are not counted twice. A second surface just inside it, with negative density, leaves a dense outer shell round lighter marrow:
// that is what draws the bright cortical lines on a real radiograph.
import * as THREE from 'three';
import { lerp, smooth } from './util.js';

// ---------- shapes: each returns a function (x, y, z) -> distance to its surface in mm, negative inside ----------
const cone = (a, b, ra, rb) => { const [ax, ay, az] = a, u = b[0] - ax, v = b[1] - ay, w = b[2] - az, q = 1 / (u * u + v * v + w * w), dr = rb - ra; return (X, Y, Z) => { const x = X - ax, y = Y - ay, z = Z - az; let t = (x * u + y * v + z * w) * q; t = t < 0 ? 0 : t > 1 ? 1 : t; const i = x - u * t, j = y - v * t, k = z - w * t; return Math.sqrt(i * i + j * j + k * k) - ra - dr * t; }; };
const ball = ([a, b, c], r) => (X, Y, Z) => { const x = X - a, y = Y - b, z = Z - c; return Math.sqrt(x * x + y * y + z * z) - r; };
const sheet = (A, B, C, r) => { // flat triangular sheet of half-thickness r (the wing of the hip bone is a fan of these)
  const E = [[A, B], [B, C], [C, A]].map(([s, e]) => { const u = [e[0] - s[0], e[1] - s[1], e[2] - s[2]]; return [s[0], s[1], s[2], ...u, 1 / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2)]; }), [, , , a, b, c] = E[0], [, , , d, e, f] = E[2];
  let nx = b * -f + c * e, ny = c * -d + a * f, nz = a * -e + b * d; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
  const S = E.map(([x, y, z, u, v, w]) => { const sx = v * nz - w * ny, sy = w * nx - u * nz, sz = u * ny - v * nx; return [sx, sy, sz, sx * x + sy * y + sz * z]; }), k0 = nx * A[0] + ny * A[1] + nz * A[2];
  return (X, Y, Z) => { let inside = true, m = 1e18; for (let i = 0; i < 3; i++) { const s = S[i]; if (s[0] * X + s[1] * Y + s[2] * Z - s[3] > 0) inside = false; } if (inside) return Math.abs(nx * X + ny * Y + nz * Z - k0) - r;
    for (let i = 0; i < 3; i++) { const g = E[i], x = X - g[0], y = Y - g[1], z = Z - g[2]; let t = (x * g[3] + y * g[4] + z * g[5]) * g[6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const p = x - g[3] * t, q = y - g[4] * t, h = z - g[5] * t, D = p * p + q * q + h * h; if (D < m) m = D; } return Math.sqrt(m) - r; };
};
const union = (fs) => (x, y, z) => { let m = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) { const d = fs[i](x, y, z); if (d < m) m = d; } return m; };
const join = (k, fs) => (x, y, z) => { let m = fs[0](x, y, z); for (let i = 1; i < fs.length; i++) { const d = fs[i](x, y, z), h = k - Math.abs(m - d); m = (m < d ? m : d) - (h > 0 ? h * h / (4 * k) : 0); } return m; };

// ---------- closed surfaces of f < 0 on a grid of h mm (surface nets), outside = front face; 'shell' gives a second surface that much further in ----------
export function solid(f, lo, hi, h, shell = null) {
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1, D = new Float32Array(nx * ny * nz).fill(99), at = (i, j, k) => i + nx * (j + ny * k), B = 4;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) { // blocks that are far from any surface are skipped
    const half = (B - 1) / 2, c = f(lo[0] + (i0 + half) * h, lo[1] + (j0 + half) * h, lo[2] + (k0 + half) * h), far = Math.abs(c) > (half + 1) * 1.7321 * h + 9;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++) { const v = far ? c : f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h); D[at(i, j, k)] = i && j && k && i < nx - 1 && j < ny - 1 && k < nz - 1 ? v : Math.max(0.01, v); }
  }
  const surface = (V) => {
    const id = new Int32Array(nx * ny * nz).fill(-1), pos = [], idx = [], c = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let m = 0; for (let q = 0; q < 8; q++) { c[q] = V[at(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2))]; if (c[q] < 0) m |= 1 << q; } if (!m || m === 255) continue; let x = 0, y = 0, z = 0, n = 0;
      for (let q = 0; q < 8; q++) for (let b = 1; b < 8; b <<= 1) if (!(q & b) && (c[q] < 0) !== (c[q | b] < 0)) { const t = c[q] / (c[q] - c[q | b]); x += (q & 1) + (b === 1 ? t : 0); y += (q >> 1 & 1) + (b === 2 ? t : 0); z += (q >> 2) + (b === 4 ? t : 0); n++; }
      id[at(i, j, k)] = pos.length / 3; pos.push(lo[0] + (i + x / n) * h, lo[1] + (j + y / n) * h, lo[2] + (k + z / n) * h);
    }
    const quad = (a, b, d, e, flip) => (flip ? idx.push(a, d, b, a, e, d) : idx.push(a, b, d, a, d, e));
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const s = V[at(i, j, k)] < 0;
      if (j && k && s !== V[at(i + 1, j, k)] < 0) quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !s);
      if (i && k && s !== V[at(i, j + 1, k)] < 0) quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !s);
      if (i && j && s !== V[at(i, j, k + 1)] < 0) quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !s); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
  };
  return [surface(D), shell ? surface(D.map((v, q) => v + shell(lo[1] + (Math.floor(q / nx) % ny) * h))) : null];
}

// ---------- the bones (patient's left side; the right side is the mirror image) ----------
const HEAD = [92, -492, -14], R0 = ball(HEAD, 0);
const femur = join(9, [ball(HEAD, 23.6), cone([99, -498, -15], [130, -523, -17], 15, 16.5), cone([137, -504, -25], [140, -528, -20], 10.5, 14.5), ball([116, -553, -27], 7.5), cone([133, -533, -17], [127, -600, -16], 16.5, 14.2), cone([127, -600, -16], [122, -780, -14], 14.2, 13.6)]);
const CREST = [[124, -424, 22, 5], [134, -403, 14, 4.6], [140, -381, 0, 4.4], [139, -362, -18, 4.4], [130, -347, -38, 4.6], [114, -339, -57, 4.8], [94, -339, -75, 5], [74, -348, -88, 5.6], [58, -364, -96, 6.4]], ROOF = [94, -446, -30];
const AX = [0.66, -0.52, 0.38].map(v => v / Math.hypot(0.66, 0.52, 0.38)), cup = (x, y, z) => Math.max(R0(x, y, z) - 33.5, (x - HEAD[0]) * AX[0] + (y - HEAD[1]) * AX[1] + (z - HEAD[2]) * AX[2] - 5);   // the socket opens outward, down and forward
const hipBone = join(8, [cup,
  cone([97, -456, -20], [90, -424, -44], 14, 10), cone([80, -466, -16], [62, -430, -50], 9, 9), cone([62, -430, -50], [46, -396, -80], 9, 12),                 // roof of the socket, brim, sacroiliac joint
  join(5, [union(CREST.slice(1).map((b, i) => sheet(ROOF, CREST[i], b, 2.6))), union(CREST.slice(1).map((b, i) => cone(CREST[i], b, CREST[i][3], b[3])))]),      // wing and crest
  cone([74, -480, 6], [40, -487, 28], 9, 6.6), cone([40, -487, 28], [10, -493, 38], 6.6, 8), cone([10, -495, 38], [9.5, -519, 32], 7.6, 7.2),                // superior ramus, body of the pubis
  cone([12, -522, 30], [40, -553, -10], 5.8, 6.6), cone([78, -514, -30], [64, -549, -40], 12.5, 13), cone([64, -549, -40], [44, -556, -18], 11, 7)]);        // inferior ramus, ischium
export const hip = (x, y, z) => Math.max(hipBone(x, y, z), 25.4 - R0(x, y, z));                                                                                      // joint space round the femoral head
const sacralBody = join(12, [cone([3, -364, -90], [3, -428, -108], 20, 14), cone([3, -428, -108], [3, -474, -92], 13, 5), cone([19, -370, -94], [41, -382, -96], 16, 11), cone([17, -398, -102], [30, -412, -104], 14, 7), cone([-13, -370, -94], [-35, -382, -96], 16, 11), cone([-11, -398, -102], [-24, -412, -104], 14, 7)]);
const sacrum = (x, y, z) => { let d = sacralBody(x, y, z); const u = Math.abs(x - 3), t = Math.min(1, Math.max(0, (z + 118) / 34)); for (let i = 0; i < 4; i++) { const h = 3.3 - i * 0.3 - Math.hypot(u - (15.5 - i * 2 + t * 3), (y + 386 + i * 15.5) * 1.25), k = Math.max(5 - Math.abs(d - h), 0); d = Math.max(d, h) + k * k / 20; } return d; };   // with its foramina

// returns [geometry, attenuation per mm, mirror] for the outer surface and for the marrow inside it
export function pelvisAndFemurs() {
  const res = []; for (const [f, lo, hi, h, shell, mu, mi] of [[femur, [58, -640, -62], [162, -462, 26], 3, (y) => lerp(1.7, 4.6, smooth(-540, -610, y)), 0.0165, -0.0112], [hip, [-3, -576, -112], [152, -324, 56], 3.2, () => 1.6, 0.0150, -0.0100]]) { const [o, i] = solid(f, lo, hi, h, shell); for (const m of [-1, 1]) res.push([o, mu, m], [i, mi, m]); }
  res.push([solid(sacrum, [-52, -486, -134], [58, -340, -66], 2.8)[0], 0.0056, 1]); return res;
}
// one vertebral body: a drum with a waist, rounded lips and slightly hollow end plates (unit size, scaled per level)
export function vertebra() {
  const pts = [], lip = 0.07; for (let i = 0; i <= 5; i++) { const r = 0.9 * i / 5; pts.push([r, -0.5 + lip * (1 - (r / 0.9) ** 2)]); }
  for (let i = 1; i < 14; i++) { const y = -0.47 + 0.94 * i / 14, e = Math.abs(y) / 0.47; pts.push([0.875 + 0.125 * e ** 2.6 - (e > 0.94 ? 0.02 : 0), y]); } for (let i = 5; i >= 0; i--) { const r = 0.9 * i / 5; pts.push([r, 0.5 - lip * (1 - (r / 0.9) ** 2)]); }
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 26);
}
