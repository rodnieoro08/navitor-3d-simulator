// Parametric anatomy (mm). Patient frame: X = left, Y = head, Z = anterior. Origin = centre of the aortic annulus.
import * as THREE from 'three';
import { D2R, R2D, clamp, lerp, smooth, beamDir, mulberry32, CASE } from './util.js';

export const R_ANN = CASE.annulusMm / 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- root frame: the two "true" edge-on beams define the annular plane exactly ----------
export function buildFrame() {
  const b1 = beamDir(CASE.cuspOverlapTrue.lao, CASE.cuspOverlapTrue.cra);
  const b2 = beamDir(CASE.threeCuspTrue.lao, CASE.threeCuspTrue.cra);
  const n = new THREE.Vector3().crossVectors(b1, b2).normalize();
  if (n.y < 0) n.negate();
  // azimuth 0 = screen-right of the cusp-overlap view (RCC/LCC commissure). NCC is at 180 (screen-left).
  const ex = new THREE.Vector3().crossVectors(b1.clone().negate(), n).normalize();
  const ey = new THREE.Vector3().crossVectors(n, ex).normalize();
  const dir = (az, out = new THREE.Vector3()) => out.copy(ex).multiplyScalar(Math.cos(az * D2R)).addScaledVector(ey, Math.sin(az * D2R));
  const cuspAz = { RCC: -60, LCC: 60, NCC: 180 };
  const commAz = { RL: 0, LN: 120, NR: 240 };
  const azOf = v => Math.atan2(v.dot(ey), v.dot(ex)) * R2D;
  return { b1, b2, n, ex, ey, dir, cuspAz, commAz, azOf,
    pt: (az, r, z, out = new THREE.Vector3()) => dir(az, out).multiplyScalar(r).addScaledVector(n, z) };
}

// ---------- centreline (also the stiff-wire path) ----------
export class Path {
  constructor(pts, radii) {
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = this.curve.getLength();
    const N = Math.round(len);
    this.P = this.curve.getSpacedPoints(N);
    this.N = N; this.h = len / N; this.length = len;
    this.T = this.P.map((p, i) => { const a = this.P[Math.max(0, i - 1)], b = this.P[Math.min(N, i + 1)]; return b.clone().sub(a).normalize(); });
    const w = 14;
    this.K = this.P.map((_, i) => { const a = this.T[Math.max(0, i - w)], b = this.T[Math.min(N, i + w)]; const span = (Math.min(N, i + w) - Math.max(0, i - w)) * this.h; return b.clone().sub(a).multiplyScalar(1 / Math.max(span, 1)); });
    this.kappa = this.K.map(k => k.length());
    this.wp = pts.map(p => this.nearest(p)); // arclength (mm) of every waypoint
    this.radii = radii;
    { // smoothed flex requirement
      const raw = this.kappa.map(k => 0.92 * (1 - Math.exp(-k * 60))); const w2 = 32; this.flexArr = raw.map((_, i) => { let a = 0, c = 0; for (let j = Math.max(0, i - w2); j <= Math.min(N, i + w2); j++) { a += raw[j]; c++; } return a / c; });
    }
    // parallel transport frames
    this.Nn = []; this.Bn = [];
    let nrm = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i <= N; i++) {
      const t = this.T[i];
      nrm = nrm.clone().addScaledVector(t, -nrm.dot(t));
      if (nrm.lengthSq() < 1e-6) nrm.set(1, 0, 0).addScaledVector(t, -t.x);
      nrm.normalize();
      this.Nn.push(nrm.clone()); this.Bn.push(new THREE.Vector3().crossVectors(t, nrm).normalize());
    }
  }
  nearest(p) { let best = 1e9, bi = 0; for (let i = 0; i <= this.N; i++) { const d = this.P[i].distanceToSquared(p); if (d < best) { best = d; bi = i; } } return bi * this.h; }
  idx(s) { return clamp(s / this.h, 0, this.N); }
  _lerpV(arr, s, out) { const f = this.idx(s), i = Math.floor(f), j = Math.min(this.N, i + 1), t = f - i; return out.copy(arr[i]).lerp(arr[j], t); }
  pos(s, out = new THREE.Vector3()) {
    if (s < 0) return out.copy(this.P[0]).addScaledVector(this.T[0], s);
    if (s > this.length) return out.copy(this.P[this.N]).addScaledVector(this.T[this.N], s - this.length);
    return this._lerpV(this.P, s, out);
  }
  tan(s, out = new THREE.Vector3()) { return this._lerpV(this.T, s, out).normalize(); }
  kap(s) { const f = this.idx(s), i = Math.floor(f), j = Math.min(this.N, i + 1); return lerp(this.kappa[i], this.kappa[j], f - i); }
  outer(s, out = new THREE.Vector3()) { // unit vector pointing away from the centre of curvature (greater-curve side)
    this._lerpV(this.K, s, out); if (out.lengthSq() < 1e-9) return out.set(0, 0, 0); return out.normalize().negate();
  }
  radius(s) { // piecewise smooth interpolation through waypoint radii
    const w = this.wp; if (s <= w[0]) return this.radii[0]; if (s >= w[w.length - 1]) return this.radii[this.radii.length - 1];
    let i = 0; while (i < w.length - 2 && s > w[i + 1]) i++;
    return lerp(this.radii[i], this.radii[i + 1], smooth(w[i], w[i + 1], s));
  }
  flexReq(s) { const f = this.idx(s), i = Math.floor(f), j = Math.min(this.N, i + 1); return lerp(this.flexArr[i], this.flexArr[j], f - i); }
  shift(s) { return 6 * this.flexReq(s); } // lumen is displaced to the greater curve relative to the wire path
  // Azimuth frame of the aortic root, carried along the centreline by parallel transport (no twist). A shaft that transmits torque 1:1 keeps its
  // angle in this frame, so a marker pattern set in the descending aorta can be compared with the native commissures at the annulus.
  setAzFrame(s0, ex, ey) {
    const i = Math.round(this.idx(s0)), N = this.Nn[i], B = this.Bn[i];
    this.azc = [ex.dot(N), ex.dot(B), ey.dot(N), ey.dot(B)];
  }
  e1(s, out = new THREE.Vector3()) { const f = this.idx(s), i = Math.floor(f), j = Math.min(this.N, i + 1), t = f - i, c = this.azc; _n.copy(this.Nn[i]).lerp(this.Nn[j], t); _b.copy(this.Bn[i]).lerp(this.Bn[j], t); return out.copy(_n).multiplyScalar(c[0]).addScaledVector(_b, c[1]).normalize(); }
  e2(s, out = new THREE.Vector3()) { const f = this.idx(s), i = Math.floor(f), j = Math.min(this.N, i + 1), t = f - i, c = this.azc; _n.copy(this.Nn[i]).lerp(this.Nn[j], t); _b.copy(this.Bn[i]).lerp(this.Bn[j], t); return out.copy(_n).multiplyScalar(c[2]).addScaledVector(_b, c[3]).normalize(); }
  // radial unit vector at azimuth az (deg) around the centreline at s
  azDir(s, az, out = new THREE.Vector3()) { this.e1(s, _p).multiplyScalar(Math.cos(az * D2R)); this.e2(s, out).multiplyScalar(Math.sin(az * D2R)); return out.add(_p); }
}
const _n = new THREE.Vector3(), _b = new THREE.Vector3(), _p = new THREE.Vector3();

export function buildPaths(F) {
  const n = F.n;
  const A = t => n.clone().multiplyScalar(t);
  const pts = [], rad = [];
  const add = (p, r) => { pts.push(p); rad.push(r); };
  add(V(-92, -520, 36), 3);   // outside the skin
  add(V(-80, -488, 28), 4.6); // right CFA (large-bore side)
  add(V(-70, -450, 16), 4.4);
  add(V(-58, -414, 6), 4.2);
  add(V(-68, -380, -4), 4.0);  // first iliac bend (tortuous)
  add(V(-52, -350, -12), 3.4);  // calcified plaque sits on this stretch
  add(V(-60, -320, -20), 3.8);  // second bend
  add(V(-38, -290, -32), 5.2);
  add(V(-12, -262, -46), 7);   // bifurcation
  add(V(2, -225, -56), 9);
  add(V(12, -170, -62), 9.8);
  add(V(20, -115, -66), 10.8);
  add(V(28, -40, -70), 11.4);
  add(V(32, 30, -68), 11.6);   // descending thoracic
  add(V(32, 80, -62), 11.8);
  add(V(24, 120, -50), 13.5);
  add(V(-2, 148, -34), 15);
  add(V(-50, 150, -16), 15.5);
  add(V(-84, 141, -9), 16);
  add(V(-104, 119, -1), 16.4); add(A(139), 16.5); add(A(106), 16.5); add(A(70), 16.2); add(A(36), 16.2);
  add(A(0), 14);               // annulus (origin)
  const ant = V(0, 0, 1).addScaledVector(n, -n.z).normalize();     // the LV axis leaves the root axis toward the (anterior) apex
  add(A(-30), 12.5); add(A(-60).addScaledVector(ant, 5), 12); add(A(-90).addScaledVector(ant, 17), 10); // LV
  const path = new Path(pts, rad);
  const lm = {
    cfa: path.wp[1], plaque: path.wp[5], bif: path.wp[8],
    descStart: path.wp[11], descTop: path.wp[14], archStart: path.wp[14], archApex: path.wp[17],
    ascTop: path.wp[18], ann: 0, skin: path.wp[1] - 6,
  };
  lm.ann = path.nearest(V(0, 0, 0));
  lm.ascDone = lm.ann - 45;
  lm.apex = path.length;
  path.setAzFrame(lm.ann, F.ex, F.ey);
  // descending aorta level with the annulus: where the marker pattern is checked before the arch. lm.check = nosecone position that puts the markers there.
  lm.level = lm.bif; while (lm.level < lm.archStart && path.pos(lm.level).y < 0) lm.level += 0.5;
  lm.check = lm.level + 25;
  // left iliac (for the pigtail access)
  const left = new Path([V(-12, -262, -46), V(26, -296, -40), V(54, -340, -28), V(68, -396, -14), V(80, -460, 4), V(90, -520, 20)], [7, 4.6, 4.4, 4.3, 4.3, 3]);
  return { path, lm, left, A, pts, lumen: lumenOf(F, path, lm) };
}

// ---------- lumens: radius and centre of the vessel around the device path. One definition for the walls, the contrast and the tests ----------
export const DEVICE_R = 3.15;                      // FlexNav LG capsule / integrated sheath radius (6.3 mm)
const CLEAR = 0.35;                                // the drawn wall never comes closer to the device than this
export function lumenOf(F, path, lm) {
  const rAt = (s, az) => {
    const z = lm.ann - s;                          // mm above the annulus (the path is straight along the root axis there)
    if (z < 0) return lvProfile(z)[0] + 0.5 * (1 - smooth(0, 9, -z));          // the annulus gives a little to the oversized frame
    const tube = Math.max(path.radius(s), DEVICE_R + CLEAR);
    if (z > 46) return tube;
    const [b, l] = sinusProfile(z), root = b + l * Math.cos(3 * (az - 180) * D2R) + 0.5 * (1 - smooth(0, 7, z));
    return lerp(root, tube, smooth(30, 46, z));
  };
  // the vessel centre lies toward the outer curve of the wire path. The offset is a smooth vector field, so the wall has no steps where the curvature changes.
  const N = path.N, O = new Float64Array((N + 1) * 3), v = new THREE.Vector3(), lim = (s) => Math.max(0, rAt(s, 0) - DEVICE_R - CLEAR);
  for (let i = 0; i <= N; i++) { const s = i * path.h; path.outer(s, v).multiplyScalar(Math.min(path.shift(s), lim(s)) * smooth(lm.ann - 70, lm.ann - 110, s)); O[i * 3] = v.x; O[i * 3 + 1] = v.y; O[i * 3 + 2] = v.z; }
  for (let pass = 0; pass < 3; pass++) for (let c = 0; c < 3; c++) { const pre = new Float64Array(N + 2), w = 14; for (let i = 0; i <= N; i++) pre[i + 1] = pre[i] + O[i * 3 + c]; for (let i = 0; i <= N; i++) { const a = Math.max(0, i - w), b = Math.min(N, i + w); O[i * 3 + c] = (pre[b + 1] - pre[a]) / (b - a + 1); } }
  const offV = (s, out = new THREE.Vector3()) => { const f = path.idx(s), i = Math.floor(f), j = Math.min(N, i + 1), t = f - i; out.set(O[i * 3] * (1 - t) + O[j * 3] * t, O[i * 3 + 1] * (1 - t) + O[j * 3 + 1] * t, O[i * 3 + 2] * (1 - t) + O[j * 3 + 2] * t); const l = out.length(), m = lim(s); return l > m ? out.multiplyScalar(m / l) : out; };
  const off = (s) => offV(s, _q).length();
  const centre = (s, out = new THREE.Vector3()) => { path.pos(s, out); return s < lm.ann - 60 ? out.add(offV(s, _q)) : out; };
  return { rAt, off, centre, offV };
}
const _q = new THREE.Vector3();

// ---------- mesh helpers ----------
export function tubeGeom(path, s0, s1, radiusFn, { radial = 20, step = 3, shiftFn = null } = {}) {
  const rings = Math.max(2, Math.ceil((s1 - s0) / step)) + 1;
  const pos = new Float32Array(rings * (radial + 1) * 3), aS = new Float32Array(rings * (radial + 1));
  const idx = [];
  const p = new THREE.Vector3(), o = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const s = lerp(s0, s1, i / (rings - 1));
    path.pos(s, p);
    const k = clamp(s / path.h, 0, path.N), a = Math.floor(k), t = k - a, b = Math.min(path.N, a + 1);
    const Nn = path.Nn[a].clone().lerp(path.Nn[b], t).normalize(), Bn = path.Bn[a].clone().lerp(path.Bn[b], t).normalize();
    if (shiftFn) { path.outer(s, o); p.addScaledVector(o, shiftFn(s)); }
    const r = radiusFn(s);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), q = (i * (radial + 1) + j) * 3;
      pos[q] = p.x + (Nn.x * c + Bn.x * sn) * r; pos[q + 1] = p.y + (Nn.y * c + Bn.y * sn) * r; pos[q + 2] = p.z + (Nn.z * c + Bn.z * sn) * r;
      aS[i * (radial + 1) + j] = i / (rings - 1);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(aS, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// Skin around a centreline: radius may depend on the azimuth (sinuses). Always wound so that the outside is the front face; optional end caps make it a closed volume.
export function skinGeom(path, s0, s1, radiusFn, { radial = 48, step = 2.5, centre = null, caps = false, group = null, cut = null } = {}) {
  const rings = Math.max(2, Math.ceil(Math.abs(s1 - s0) / step)) + 1, R1 = radial + 1, nv = rings * R1 + (caps ? 2 : 0);
  const pos = new Float32Array(nv * 3), aS = new Float32Array(nv), uv = new Float32Array(nv * 2), aW = new Float32Array(nv), aC = cut ? new Float32Array(nv) : null, idx = [];
  const c = new THREE.Vector3(), d = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const s = lerp(s0, s1, i / (rings - 1)); if (centre) centre(s, c); else path.pos(s, c); path.e1 && path.azc ? (path.e1(s, e1), path.e2(s, e2)) : (path._lerpV(path.Nn, s, e1), path._lerpV(path.Bn, s, e2));
    for (let j = 0; j <= radial; j++) {
      const az = j / radial * 360, r = radiusFn(s, az); d.copy(e1).multiplyScalar(Math.cos(az * D2R) * r).addScaledVector(e2, Math.sin(az * D2R) * r).add(c);
      const k = i * R1 + j; pos[k * 3] = d.x; pos[k * 3 + 1] = d.y; pos[k * 3 + 2] = d.z; aS[k] = i / (rings - 1); uv[k * 2] = az / 360 * 4; uv[k * 2 + 1] = s / 26; aW[k] = group ? group(s) : 0; if (cut) aC[k] = cut(d, s);
    }
  }
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < radial; j++) { const a = i * R1 + j, b = a + R1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  if (caps) for (const [e, ring] of [[0, 0], [1, rings - 1]]) {
    const k = rings * R1 + e, s = e ? s1 : s0; if (centre) centre(s, c); else path.pos(s, c); pos[k * 3] = c.x; pos[k * 3 + 1] = c.y; pos[k * 3 + 2] = c.z; aS[k] = e; aW[k] = group ? group(s) : 0;
    for (let j = 0; j < radial; j++) { const a = ring * R1 + j; if (e) idx.push(a, k, a + 1); else idx.push(a, a + 1, k); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(aS, 1)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aW', new THREE.BufferAttribute(aW, 1)); if (cut) g.setAttribute('aC', new THREE.BufferAttribute(aC, 1));
  g.setIndex(idx); orient(g, rings, R1); g.computeVertexNormals(); seam(g, rings, R1); return g;
}
// outward winding, decided from the geometry itself: the first ring's faces must look away from the ring centre
function orient(g, rings, R1) {
  const p = g.attributes.position, ix = g.index.array, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3(); const i = Math.floor((rings - 1) / 2);
  for (let j = 0; j < R1 - 1; j++) { a.fromBufferAttribute(p, i * R1 + j); m.add(a); } m.multiplyScalar(1 / (R1 - 1));
  const q = i * (R1 - 1) * 6; a.fromBufferAttribute(p, ix[q]); b.fromBufferAttribute(p, ix[q + 1]); c.fromBufferAttribute(p, ix[q + 2]);
  const nrm = b.clone().sub(a).cross(c.clone().sub(a)); if (nrm.dot(a.clone().sub(m)) < 0) for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
}
function seam(g, rings, R1) { // same normal on both sides of the 0/360 seam
  const n = g.attributes.normal; for (let i = 0; i < rings; i++) { const a = i * R1, b = a + R1 - 1; const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b), l = Math.hypot(x, y, z) || 1; n.setXYZ(a, x / l, y / l, z / l); n.setXYZ(b, x / l, y / l, z / l); }
}

// surface of revolution about the root axis with 3 sinus lobes; profile(z) -> [base, lobe]
export function rootGeom(F, z0, z1, profile, { nz = 36, nt = 54 } = {}) {
  const pos = [], aS = [], idx = [];
  for (let i = 0; i <= nz; i++) {
    const z = lerp(z0, z1, i / nz);
    const [base, lobe] = profile(z);
    for (let j = 0; j <= nt; j++) {
      const th = (j / nt) * 360;
      const r = base + lobe * Math.cos(3 * (th - 180) * D2R);
      const p = F.pt(th, r, z); pos.push(p.x, p.y, p.z); aS.push(i / nz);
    }
  }
  for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) { const a = i * (nt + 1) + j, b = a + nt + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.Float32BufferAttribute(aS, 1));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
export const sinusProfile = z => {
  let base;
  if (z <= 0) base = lerp(12.6, 12, smooth(-3, 0, z));
  else if (z < 12) base = lerp(12, 15.2, smooth(0, 12, z));
  else if (z < 24) base = lerp(15.2, 13.6, smooth(12, 24, z));
  else base = lerp(13.6, 16.4, smooth(24, 38, z));
  const lobe = 2.9 * Math.pow(Math.sin(Math.PI * clamp(z / 24, 0, 1)), 1.2);
  return [base, lobe];
};
export const lvProfile = z => { // z negative (into LV)
  const d = -z;
  const pts = [[0, 12], [5, 12.2], [12, 13.2], [28, 20], [46, 23.5], [64, 21.5], [80, 14], [90, 5], [95, 0.6]];   // about 47 mm across, 90 mm long
  let r = 0.5;
  for (let i = 0; i < pts.length - 1; i++) if (d >= pts[i][0] && d <= pts[i + 1][0]) r = lerp(pts[i][1], pts[i + 1][1], smooth(pts[i][0], pts[i + 1][0], d));
  return [r, 0];
};
