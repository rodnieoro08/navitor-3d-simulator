// Static anatomy. Every object carries an "anat" material (3D view) and / or a "flu" material (X-ray view); the registry swaps them per render pass.
//
// 3D view:   the far wall of each vessel is solid tissue, the near wall is clear glass that only shows at its edges, so the device is always visible inside.
// X-ray view: closed volumes write their signed depth, front face + and back face -, into a float buffer. The sum is the thickness of tissue the beam
//             crossed, times its density. That is how a real detector sees the heart, the spine or a contrast-filled aorta.
import * as THREE from 'three';
import { D2R, clamp, lerp, smooth, mulberry32, CASE } from './util.js';
import { R_ANN, Path, skinGeom, sinusProfile } from './anatomy.js';
import { pelvisAndFemurs, vertebra } from './bones.js';

export const U = { beat: { value: new THREE.Vector3() } };   // root motion (mm, world)

// ---------------------------------------------------------------- materials
export function anatMat(color, opacity = 1, o = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: o.rough ?? 0.55, metalness: o.metal ?? 0.05, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite: opacity >= 0.95, emissive: o.emissive ?? 0x000000, flatShading: !!o.flat });
}
// constant attenuation (thin metal parts)
export function fluMat(att) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(att, att, att), blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
}
// tubes and struts: density follows the chord through a cylinder (soft edge)
export function fluTube(att, soft = 0.3) {
  return new THREE.ShaderMaterial({
    uniforms: { uAtt: { value: att }, uSoft: { value: soft } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vN; uniform float uAtt; uniform float uSoft; void main(){ float c = abs(normalize(vN).z); float a = uAtt*(uSoft + (1.0-uSoft)*pow(c,0.75)); gl_FragColor = vec4(vec3(a),1.0); }',
  });
}
// closed volume: thickness x density (per mm). mu may be negative (lung: less dense than the chest around it).
// These are drawn into a buffer without multisampling: front and back faces must be read at exactly the same point, or thin triangles leave stray dots.
export function fluVol(mu, beat = false, grad = false) {   // grad: density runs from uMu to uMuE along the part (a contrast front)
  const m = new THREE.ShaderMaterial({
    uniforms: { uMu: { value: mu }, uMuE: { value: mu }, uBeat: U.beat, uC: { value: new THREE.Vector3() }, uR: { value: 1e4 } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    vertexShader: `${beat ? 'attribute float aW;' : ''} ${grad ? 'attribute float aS; varying float vS;' : ''} uniform vec3 uBeat; uniform vec3 uC; uniform float uR; varying float vD; varying float vR; void main(){ ${grad ? 'vS = aS;' : ''} vec3 p = position; ${beat ? 'p += uBeat*aW;' : ''} vec4 mv = modelViewMatrix*vec4(p,1.0); vD = mv.z - (modelViewMatrix*vec4(uC,1.0)).z; vR = 4.0 + uR*max(length(modelMatrix[0].xyz), max(length(modelMatrix[1].xyz), length(modelMatrix[2].xyz))); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `varying float vD; varying float vR; ${grad ? 'varying float vS; uniform float uMuE;' : ''} uniform float uMu; void main(){ float s = gl_FrontFacing ? 1.0 : -1.0; gl_FragColor = vec4(vec3(s*clamp(vD,-vR,vR)*${grad ? 'mix(uMu,uMuE,clamp(vS,0.0,1.0))' : 'uMu'}),1.0); }`,
  }); m.userData.vol = true; return m;
}
// 3D tissue. kind 'far' = solid far wall seen from inside, 'near' = glass near wall (alpha rises toward the silhouette)
let bumpTex = null;
function tissueBump() {
  if (bumpTex || typeof document === 'undefined') return bumpTex; const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), rnd = mulberry32(5);
  x.fillStyle = '#808080'; x.fillRect(0, 0, n, n);
  for (let i = 0; i < 1500; i++) { const px = rnd() * n, py = rnd() * n, r = 3 + rnd() * 16, k = rnd() < 0.5 ? 255 : 0, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, `rgba(${k},${k},${k},0.13)`); g.addColorStop(1, `rgba(${k},${k},${k},0)`); x.fillStyle = g; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { x.save(); x.translate(ox, oy); x.fillRect(px - r, py - r, 2 * r, 2 * r); x.restore(); } }
  bumpTex = new THREE.CanvasTexture(c); bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping; return bumpTex;
}
export function tissue(kind, color, o = {}) {
  const near = kind === 'near';
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: near ? 0.3 : 0.52, metalness: 0, clearcoat: near ? 0.5 : 0.28, clearcoatRoughness: 0.35, side: near ? THREE.FrontSide : THREE.BackSide, transparent: near, depthWrite: !near, bumpMap: tissueBump(), bumpScale: o.bump ?? (near ? 0.4 : 1.1), envMapIntensity: near ? 0.8 : 0.45, sheen: near ? 0 : 0.35, sheenColor: new THREE.Color(0xffb0a0), sheenRoughness: 0.6 });
  const A0 = { value: o.a0 ?? 0.05 }, A1 = { value: o.a1 ?? 0.62 }, PW = { value: o.pow ?? 2.4 };
  // where two vessels join, each wall is open inside the other: 'holes' are cones along the branches (for the parent), aC is the distance to the parent's wall (for the branch)
  const f = (x) => x.toFixed(4), v3 = (v) => `vec3(${f(v.x)},${f(v.y)},${f(v.z)})`, holes = (o.holes || []).map(([a, b, ra, rb, first]) => { const ba = b.clone().sub(a); return `{ vec3 pa = vP - ${v3(a)}, ba = ${v3(ba)}; float t = dot(pa,ba)/${f(ba.lengthSq())}, k = clamp(t,0.0,1.0); if (${first ? 't > 0.0 && ' : ''}length(pa - ba*k) < mix(${f(ra)},${f(rb)},k)) discard; }`; }).join('\n') + (o.cut ? '\nif (vC < 0.0) discard;' : '');
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uBeat = U.beat; sh.uniforms.uA0 = A0; sh.uniforms.uA1 = A1; sh.uniforms.uPw = PW;
    if (o.beat) sh.vertexShader = 'attribute float aW; uniform vec3 uBeat;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += uBeat*aW;');
    if (holes) { sh.vertexShader = `varying vec3 vP; ${o.cut ? 'attribute float aC; varying float vC;' : ''}\n` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vP = position; ${o.cut ? 'vC = aC;' : ''}`); sh.fragmentShader = `varying vec3 vP; ${o.cut ? 'varying float vC;' : ''}\n` + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + holes); }
    if (near) sh.fragmentShader = 'uniform float uA0; uniform float uA1; uniform float uPw;\n' + sh.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a = mix(uA0, uA1, pow(1.0 - clamp(abs(dot(normal, geometryViewDir)), 0.0, 1.0), uPw));\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => `tissue-${kind}-${o.beat ? 1 : 0}-${holes}`;
  return m;
}
// contrast medium in the 3D view: the same wave-front, drawn as a warm glow inside the vessel
function glow(q) {
  return new THREE.ShaderMaterial({ uniforms: { uSoft: { value: q.soft }, uFront: q.front, uStr: q.str, uBeat: U.beat }, transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.BackSide,
    vertexShader: 'attribute float aS; attribute float aW; uniform vec3 uBeat; varying float vS; void main(){ vS = aS; gl_Position = projectionMatrix*modelViewMatrix*vec4(position + uBeat*aW,1.0); }',
    fragmentShader: 'varying float vS; uniform float uFront; uniform float uStr; uniform float uSoft; void main(){ float a = uStr*smoothstep(uFront, uFront-0.18, vS)*smoothstep(-0.001, uSoft, vS); gl_FragColor = vec4(a*0.92, a*0.62, a*0.18, 1.0); }' });
}

export class Registry {
  constructor() { this.items = []; this.walls = []; this.wallsOn = true; }
  add(obj, { anat = null, flu = null, group = 'static', wall = false, show = true } = {}) {
    obj.userData.matAnat = anat; obj.userData.matFlu = flu; obj.userData.show = show; obj.userData.group = group; obj.userData.wall = wall;
    obj.frustumCulled = false; this.items.push(obj); if (wall) this.walls.push(obj);
    if (anat) obj.material = anat; else if (flu) obj.material = flu;
    return obj;
  }
  setMode(mode) { // 'anat' = 3D view, 'vol' = X-ray, soft tissue, bone and contrast, 'thin' = X-ray, wires, frame and calcium
    const flu = mode !== 'anat', vol = mode === 'vol';
    for (const o of this.items) { const d = o.userData, m = flu ? d.matFlu : d.matAnat; o.visible = !!(d.show && m && (flu ? !!m.userData.vol === vol : this.wallsOn || !d.wall)); if (m && o.visible) o.material = m; }
  }
}

export function buildScene(F, P) {
  const { path, lm, left, lumen } = P;
  const reg = new Registry(), scene = new THREE.Scene();
  const rootGroup = new THREE.Group(); rootGroup.name = 'root'; scene.add(rootGroup);       // moves with the heartbeat
  const rnd = mulberry32(CASE.seed + 7);
  const add = (obj, o, parent = scene) => { parent.add(obj); return reg.add(obj, o); };
  const mesh = (g, a, f, o = {}, parent = scene) => { const m = add(new THREE.Mesh(g, a || f), { anat: a, flu: f, ...o }, parent); if (o.order != null) m.renderOrder = o.order; return m; };
  const colors = { NCC: 0xffb300, RCC: 0x43c466, LCC: 0xb07cff };
  const RED = 0xc2483f, INTIMA = 0xd98274, MUSCLE = 0xa8433f, BLUE = 0x4a72c4;           // oxygenated blood red, deoxygenated blue
  const beatW = (s) => smooth(lm.ann - 95, lm.ann - 35, s);                                // how much of the root motion a wall point at s follows
  const wall = (g, colFar, colNear, o = {}) => {                                           // vessel = solid far wall + glass near wall
    if (!o.glass) mesh(g, tissue('far', colFar, { beat: true, ...o }), null, { wall: true, order: -5 }); mesh(g, tissue('near', colNear, { beat: true, ...o }), null, { wall: true, order: 20 });
  };

  // ---------------------------------------------------------------- vessels: the branches first, because the parent wall is opened where they leave
  const rad = lumen.rAt, cen = lumen.centre, V = (x, y, z) => new THREE.Vector3(x, y, z), one = () => 1;
  // distance from a point to the wall of a tube between s0 and s1 (negative inside, 9 beyond its ends)
  const wallDist = (cp, rf, s0, s1, c = (s) => cp.pos(s)) => { const n = Math.max(2, Math.ceil(Math.abs(s1 - s0) / 1.5)), C = []; for (let i = 0; i <= n; i++) C.push(c(lerp(s0, s1, i / n)).clone()); const u = V(0, 0, 0), q = V(0, 0, 0);
    return (p) => { let best = 1e9, at = 0; for (let i = 0; i < n; i++) { u.subVectors(C[i + 1], C[i]); q.subVectors(p, C[i]); const t = q.dot(u) / u.lengthSq(), k = clamp(t, 0, 1), d = q.addScaledVector(u, -k).length(); if (d < best) { best = d; at = (!i && t < 0) || (i === n - 1 && t > 1) ? -1 : i + k; } } return at < 0 ? 9 : best - rf(lerp(s0, s1, at / n)); }; };
  const aortaDist = (s0, s1) => wallDist(path, (s) => rad(s, 0), s0, s1, cen), rootDist = (p) => { const z = p.dot(F.n), x = p.dot(F.ex), y = p.dot(F.ey); return Math.hypot(x, y) - rad(lm.ann - z, Math.atan2(y, x) / D2R); };
  const holes = [], hole = (cp, ...ss) => { for (let i = 0; i < ss.length - 1; i++) holes.push([cp.pos(ss[i]), cp.pos(ss[i + 1]), cp.radius(ss[i]) - 0.12, cp.radius(ss[i + 1]) - 0.12, !i]); };
  const branch = (pts, r, far, near, o = {}) => { const cp = new Path(pts, pts.map((_, i) => (Array.isArray(r) ? r[i] : r))), near0 = o.reach ?? 24; const g = skinGeom(cp, 0, cp.length, (s) => cp.radius(s), { radial: o.radial ?? 22, step: o.step ?? 3, group: o.group, cut: o.from ? (p, s) => (s < near0 ? o.from(p) + 0.05 : 9) : null }); wall(g, far, near, { ...o, cut: !!o.from }); return cp; };
  // arch branches
  const archPt = (s, up) => { const p = cen(s), o = path.outer(s); return p.addScaledVector(o, path.radius(s) * up); }, arch = { from: aortaDist(lm.archApex - 70, lm.archApex + 60) };
  const bct = branch([archPt(lm.archApex + 22, 0.55), archPt(lm.archApex + 22, 1.6), V(-64, 196, 2), V(-72, 226, 8)], [6.2, 5.8, 5.4, 5], INTIMA, RED, arch);        // brachiocephalic
  const lcc = branch([archPt(lm.archApex - 8, 0.55), archPt(lm.archApex - 8, 1.6), V(-24, 200, -14), V(-20, 232, -8)], [4.4, 4, 3.8, 3.6], INTIMA, RED, arch);       // left carotid
  const lsa = branch([archPt(lm.archApex - 34, 0.55), archPt(lm.archApex - 34, 1.6), V(20, 190, -34), V(46, 212, -30)], [5.2, 4.8, 4.6, 4.4], INTIMA, RED, arch);   // left subclavian
  for (const b of [bct, lcc, lsa]) hole(b, 1, 9, 18);
  // coronaries: arteries, so red. Right from the right sinus, left main from the left sinus.
  const osR = F.pt(F.cuspAz.RCC, sinusProfile(13)[0] + sinusProfile(13)[1] - 1.6, 13), osL = F.pt(F.cuspAz.LCC, sinusProfile(14)[0] + sinusProfile(14)[1] - 1.6, 14), lmEnd = V(17, 23, 5), coro = {}, cor = { radial: 14, step: 1.5, group: one, a0: 0.3, a1: 0.95, from: rootDist, reach: 7 };
  coro.rca = branch([osR, V(-14, 4, 26), V(-21, -9, 31), V(-30, -21, 35), V(-32, -35, 33), V(-25, -48, 25), V(-9, -57, 13), V(18, -65, 8), V(42, -71, 16)], [1.9, 1.8, 1.7, 1.6, 1.6, 1.5, 1.4, 1.2, 0.8], 0xc23c34, 0xd2453b, cor);
  { const lad = [osL, V(8, 25, -2), lmEnd, V(27, 13, 25), V(41, -9, 38), V(57, -36, 41), V(69, -58, 36)], lr = [2.2, 2.1, 1.9, 1.7, 1.5, 1.2, 0.8], ladP = new Path(lad, lr);
    coro.lcx = branch([lmEnd, V(31, 17, -13), V(44, -2, -26), V(47, -24, -32), V(37, -44, -30)], [1.8, 1.6, 1.5, 1.3, 0.9], 0xc23c34, 0xd2453b, { ...cor, from: wallDist(ladP, (s) => ladP.radius(s), 0, 60) });
    const x = coro.lcx; coro.lad = branch(lad, lr, 0xc23c34, 0xd2453b, { ...cor, holes: [[x.pos(0.4), x.pos(6), x.radius(0) - 0.12, x.radius(6) - 0.12, true]] }); }
  hole(coro.rca, 0, 5); hole(coro.lad, 0, 5);
  // left iliac (access for the pigtail)
  { const from = aortaDist(lm.bif - 40, lm.bif + 40), g = skinGeom(left, 0, left.length - 4, (s) => left.radius(s), { radial: 26, step: 2.5, cut: (p, s) => (s < 40 ? from(p) + 0.05 : 9) }); wall(g, INTIMA, RED, { a0: 0.08, a1: 0.7, cut: true }); hole(left, 1.5, 8, 16, 26); }
  // aorta: one skin from the annulus to the bifurcation
  wall(skinGeom(path, lm.ann, lm.bif - 4, rad, { radial: 60, step: 2, centre: cen, group: beatW }), INTIMA, RED, { a1: 0.55, holes });
  // right iliac and femoral artery: it runs on down the thigh, and the delivery system comes in through its front wall at the groin
  const fs = []; for (let s = lm.cfa + 30; s < lm.bif + 30; s += 9) fs.push(s); const fem = new Path([V(-88, -690, 3), V(-86, -590, 7), V(-82, -530, 13), V(-77.5, -487, 18.5), ...fs.map(s => cen(s))], [4.2, 4.3, 4.4, 4.5, ...fs.map(s => rad(s, 0))]), femTop = fem.nearest(cen(lm.bif + 2));
  wall(skinGeom(fem, 0, femTop, (s) => fem.radius(s), { radial: 26, step: 2.5, group: () => 0 }), INTIMA, RED, { a0: 0.08, a1: 0.7, holes: holes.slice(-3) }); P.femoral = fem;
  // left ventricle: normal size, its long axis bends forward to the apex
  wall(skinGeom(path, lm.ann, path.length + 4.4, rad, { radial: 48, step: 2.5, group: one }), MUSCLE, 0xb5524a, { a0: 0.03, a1: 0.4, bump: 2.4 });
  // right heart (deoxygenated blood, blue): femoral vein, IVC, right atrium, tricuspid, right ventricle. The pacing lead runs inside it.
  const vein = [V(-62, -520, 24), V(-58, -470, 8), V(-46, -414, -14), V(-42, -372, -28), V(-38, -326, -42), V(-36, -270, -58), V(-33, -200, -54), V(-34, -120, -40), V(-41, -62, -20), V(-46, -24, -6), V(-20, -31, 23), V(9, -35, 42), V(40, -60, 44), V(52, -70, 43)];
  const thigh = [V(-74, -690, -2), V(-68, -590, 2), V(-62, -520, 5)], vp = [...thigh, ...vein.slice(1)], vr = [4.4, 4.5, 4.7, 5, 5.4, 6, 7.5, 9.5, 10, 10.5, 12.5, 19, 13, 15.5, 9, 2], v0 = new Path(vp, vr).wp[2];   // v0: where the pelvis starts on this path
  const rh = branch(vp, vr, 0x3f62ad, BLUE, { radial: 36, step: 3, glass: true, a0: 0.035, a1: 0.5, pow: 3, group: (s) => smooth(380 + v0, 520 + v0, s) });
  P.rightHeart = rh; P.coronaries = coro;

  // ---------------------------------------------------------------- calcium on the iliac bend: embedded in the wall, never in the way of the 6.3 mm device
  const nod = new THREE.IcosahedronGeometry(1, 2);
  P.plaque = [];
  for (let i = 0; i < 11; i++) {
    const s = lm.plaque + (i - 5) * 3.6 + (rnd() - 0.5) * 2, az = 150 + (rnd() - 0.5) * 100, sc = [1.0 + rnd() * 0.8, 0.42 + rnd() * 0.18, 1.8 + rnd() * 1.5];
    const q = cen(s).addScaledVector(path.azDir(s, az), rad(s, az) + 0.16), m = mesh(nod, anatMat(0xf4ecd6, 1, { rough: 0.85 }), fluMat(0.32), { group: 'plaque' });
    m.position.copy(q); m.up.copy(path.tan(s)); m.lookAt(q.clone().add(path.azDir(s, az))); m.scale.set(sc[0], sc[2], sc[1]); P.plaque.push({ s, q, r: sc[1] });
  }
  // ---------------------------------------------------------------- native leaflets: they are pushed against the sinus wall as the frame opens
  const cuspMeshes = {}, cusps = [];
  const nA = 20, nV = 9;
  for (const k of ['NCC', 'RCC', 'LCC']) {
    const az0 = F.cuspAz[k], rest = [], open = [], idx = [], pts = [];
    for (let i = 0; i <= nA; i++) {
      const a = -1 + 2 * i / nA, th = az0 + 60 * a, zA = 19 * a * a, [b, l] = sinusProfile(zA), rA = b + l * Math.cos(3 * (th - 180) * D2R) - 0.3, zF = lerp(9.5, 19, a * a), rF = rA * (a * a) * 0.98;
      for (let j = 0; j <= nV; j++) {
        const v = j / nV, z = lerp(zA, zF, v) - 3.2 * Math.sin(Math.PI * v) * (1 - a * a), r = lerp(rA, rF, v) + 0.9 * Math.sin(Math.PI * v) * (1 - a * a);
        const p = F.pt(th, r, z); rest.push(p.x, p.y, p.z); const zo = lerp(zA, Math.max(zA, 14 + 5 * a * a), v), [b2, l2] = sinusProfile(zo), wallR = b2 + l2 * Math.cos(3 * (th - 180) * D2R);
        const q = F.pt(th, Math.min(wallR - 0.5, Math.max(14.4, lerp(rA, 15, v))), zo); open.push(q.x, q.y, q.z);
      }
    }
    for (let i = 0; i < nA; i++) for (let j = 0; j < nV; j++) { const a = i * (nV + 1) + j, b2 = a + nV + 1; idx.push(a, b2, a + 1, b2, b2 + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(rest.slice(), 3)); g.setIndex(idx); g.computeVertexNormals();
    const col = new THREE.Color(0xe9c9a6).lerp(new THREE.Color(colors[k]), 0.3);
    const m = mesh(g, new THREE.MeshPhysicalMaterial({ color: col, roughness: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.86, depthWrite: true, sheen: 0.4, sheenColor: new THREE.Color(0xffe0c8), bumpMap: tissueBump(), bumpScale: 0.8 }), null, { group: 'root', order: 2 }, rootGroup);
    cuspMeshes[k] = m; const calc = [];
    for (let i = 0; i < (k === 'NCC' ? 5 : 4); i++) {
      const vi = Math.floor((0.22 + rnd() * 0.56) * nA) * (nV + 1) + Math.floor((0.2 + rnd() * 0.6) * nV), c = mesh(nod, anatMat(0xfaf3e2, 1, { rough: 0.9 }), fluMat(0.3), { group: 'root' }, rootGroup);
      c.scale.set(0.9 + rnd() * 0.8, 0.8 + rnd() * 0.6, 1.0 + rnd() * 0.8); c.rotation.set(rnd() * 3, rnd() * 3, 0); c.position.set(rest[vi * 3], rest[vi * 3 + 1], rest[vi * 3 + 2]); calc.push([c, vi]);
    }
    cusps.push({ m, rest, open, calc, k: -1 });
  }
  const setCusps = (e) => { // e 0..1: how far the frame has opened at leaflet level
    for (const c of cusps) { if (Math.abs(c.k - e) < 0.004) continue; c.k = e; const p = c.m.geometry.attributes.position; for (let i = 0; i < p.array.length; i++) p.array[i] = lerp(c.rest[i], c.open[i], e); p.needsUpdate = true; c.m.geometry.computeVertexNormals(); for (const [o, vi] of c.calc) o.position.set(p.array[vi * 3], p.array[vi * 3 + 1], p.array[vi * 3 + 2]); }
  };
  // annulus: the plane every depth is measured from
  { const pts = []; for (let i = 0; i < 96; i++) pts.push(F.pt(i / 96 * 360, R_ANN + 0.35, 0)); const c = new THREE.CatmullRomCurve3(pts, true); mesh(new THREE.TubeGeometry(c, 160, 0.32, 8, true), new THREE.MeshBasicMaterial({ color: 0xffe14d, toneMapped: false }), null, { group: 'root', order: 3 }, rootGroup); }
  // membranous septum: under the commissure between the right and the non-coronary cusp, with the conduction bundle at its lower edge
  { const nz = 8, nt = 16, pos = [], idx = [], a0 = 198, a1 = 246; for (let i = 0; i <= nz; i++) for (let j = 0; j <= nt; j++) { const t = j / nt, top = 0.6 + 3.2 * smooth(0.55, 0.95, t), z = lerp(-5 - 0.6 * Math.sin(Math.PI * t), top, i / nz), p = F.pt(lerp(a0, a1, t), (z < 0 ? 12.15 : sinusProfile(z)[0]) - 0.12, z); pos.push(p.x, p.y, p.z); }
    for (let i = 0; i < nz; i++) for (let j = 0; j < nt; j++) { const a = i * (nt + 1) + j, b2 = a + nt + 1; idx.push(a, b2, a + 1, b2, b2 + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); mesh(g, anatMat(0xe9defc, 1, { rough: 0.6, emissive: 0x1c1636 }), null, { group: 'root' }, rootGroup);
    const hp = []; for (let i = 0; i <= 12; i++) { const t = i / 12; hp.push(F.pt(lerp(196, 262, t), 11.95, -5.3 - 0.7 * Math.sin(Math.PI * t) - 5 * smooth(0.6, 1, t))); } mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hp), 40, 0.42, 8), new THREE.MeshStandardMaterial({ color: 0xf6d34a, roughness: 0.5, emissive: 0x4a3a00 }), null, { group: 'root' }, rootGroup); P.his = F.pt(222, 12, -5.8); P.septum = F.pt(224, 12, -2); }

  // ---------------------------------------------------------------- pigtail: from the left femoral artery, over the arch, into the non-coronary sinus
  { const pts = []; for (let i = left.wp.length - 1; i >= 1; i--) pts.push(left.pos(left.wp[i])); pts.push(left.pos(left.wp[1] * 0.5), left.pos(left.wp[1] * 0.16));
    // it lies on the outer side of the lumen, clear of the delivery system that comes up beside it
    // one azimuth all the way (the outer curve of the arch), then a slow quarter turn in the ascending aorta to the non-coronary side
    const oa = path.outer(lm.archApex), azO = Math.atan2(oa.dot(path.e2(lm.archApex)), oa.dot(path.e1(lm.archApex))) / D2R, dAz = ((180 - azO + 540) % 360) - 180, side = (s) => path.azDir(s, azO + dAz * smooth(lm.ascTop + 10, lm.ann - 48, s));
    for (let s = lm.bif + 18; s < lm.ann - 46; s += 23) { const p = path.pos(s), rr = rad(s, 0) - 1.5, o = lumen.offV(s), dir = side(s), k = o.dot(dir), max = k + Math.sqrt(Math.max(0, k * k - o.lengthSq() + rr * rr)); pts.push(p.addScaledVector(dir, Math.min(DEV_GAP * smooth(lm.bif + 6, lm.bif + 40, s) + 2.2 * (1 - smooth(lm.bif + 6, lm.bif + 40, s)), max))); }
    pts.push(F.pt(180, 7, 40), F.pt(180, 10.4, 23), F.pt(180, 11.4, 11));
    const rc = 3.7, nadir = F.pt(180, 10.7, 1.1), tang = F.dir(270), cc = nadir.clone().addScaledVector(F.n, rc);
    for (let a = -90; a <= 250; a += 22) { const ra = a * D2R, q = rc * (1 - 0.16 * (a + 90) / 360); pts.push(cc.clone().addScaledVector(tang, Math.cos(ra) * q).addScaledVector(F.n, Math.sin(ra) * q)); }
    const cp = new Path(pts, pts.map(() => 0.85)), g = skinGeom(cp, 0, cp.length, () => 0.85, { radial: 10, step: 2, group: (s) => smooth(cp.length - 150, cp.length - 70, s) });
    mesh(g, beatStd({ color: 0xcfd8e6, roughness: 0.4 }), beatFlu(0.17, 0.35)); P.pigtailTip = nadir; P.pigtail = cp; }
  // ---------------------------------------------------------------- temporary pacing lead: femoral vein, IVC, right atrium, right ventricle
  { const lp = [V(-78, -660, 52), V(-68, -580, 38), ...vein.slice(0, -1)], cp = new Path(lp, lp.map(() => 0.7)), out = cp.wp[2], g = skinGeom(cp, 0, cp.length - 6, () => 0.7, { radial: 8, step: 3, group: (s) => smooth(380, 520, s - out) });   // it leaves through the skin at the groin
    mesh(g, beatStd({ color: 0xe9edf3, roughness: 0.4 }), beatFlu(0.17, 0.35)); P.lead = cp;
    for (const [d, r, l] of [[6, 1.15, 2.2], [18, 1.05, 2.6]]) { const e = mesh(new THREE.CylinderGeometry(r, r, l, 14), anatMat(0xd9dee6, 1, { metal: 1, rough: 0.3 }), fluMat(0.42), {}, rootGroup); e.position.copy(cp.pos(cp.length - d)); e.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), cp.tan(cp.length - d)); } }

  // ---------------------------------------------------------------- X-ray only: soft tissue and bone
  const vol = (g, mu, beat = false, grad = false) => { const m = fluVol(mu, beat, grad); if (!g.boundingSphere) g.computeBoundingSphere(); m.uniforms.uC.value.copy(g.boundingSphere.center); m.uniforms.uR.value = g.boundingSphere.radius; return mesh(g, null, m, { group: 'body' }); };   // depth is measured from the middle of each part
  const ball = new THREE.SphereGeometry(1, 36, 24);
  const blob = (x, y, z, rx, ry, rz, mu) => { const m = vol(ball, mu); m.position.set(x, y, z); m.scale.set(rx, ry, rz); return m; };
  blob(-84, 40, -8, 58, 128, 78, -0.0021); blob(88, 40, -8, 54, 124, 76, -0.0021);                              // lungs
  blob(-46, -196, 6, 104, 108, 92, 0.0024); blob(74, -206, 0, 78, 92, 84, 0.0021);                               // liver / diaphragm domes
  const dome = (s, end, len) => { const x = clamp((s - end) / len, 0, 1); return Math.sqrt(1 - (1 - x) * (1 - x)); };          // rounded ends: a flat end would draw a straight line across the picture
  vol(skinGeom(path, lm.ann + 1, path.length + 12, (s, az) => dome(s, lm.ann + 1, 13) * (rad(Math.min(s, path.length + 4), az) + 9.5 * smooth(lm.ann + 5, lm.ann + 26, s) * (1 - 0.5 * smooth(path.length - 6, path.length + 12, s))), { radial: 40, step: 4, caps: true, group: one }), 0.0034, true); // left ventricle with its muscle
  vol(skinGeom(rh, 420 + v0, rh.length, (s) => dome(s, 420 + v0, 24) * (rh.radius(s) + 2), { radial: 28, step: 5, caps: true, group: one }), 0.003, true);        // right heart
  vol(skinGeom(path, lm.ann + 2, lm.descStart, (s, az) => dome(-s, -lm.ann - 2, 8) * dome(s, lm.descStart, 40) * (rad(Math.min(s, lm.ann), az) + 1.6), { radial: 28, step: 5, caps: true, centre: cen, group: beatW }), 0.0022, true); // aorta (blood)
  const body = vertebra(), bone = 0.0085;
  for (let i = 0; i < 27; i++) { // spine: bodies with end plates, pedicles, spinous process
    const y = -352 + i * 20.5, z = -101 - 9 * Math.sin(i / 26 * Math.PI) + 14 * smooth(6, 0, i), big = lerp(1.18, 0.86, i / 26);
    const b = vol(body, bone); b.position.set(3, y, z); b.scale.set(18.2 * big, 16.4, 14 * big);
    for (const e of [-1, 1]) { const p = vol(ball, bone * 0.34); p.position.set(3, y + e * 7.7, z); p.scale.set(19 * big, 1.35, 14.6 * big); }
    for (const e of [-1, 1]) { const p = vol(ball, 0.014); p.position.set(3 + e * 12.5 * big, y + 2.5, z - 17); p.scale.set(3.6, 5.2, 7); }
    const sp = vol(ball, 0.009); sp.position.set(3, y - 6, z - 36); sp.scale.set(3.2, 8, 13);
  }
  for (let i = 0; i < 9; i++) for (const e of [-1, 1]) { // ribs: from the spine, round the side, down to the front
    const y = 164 - i * 27, w = lerp(92, 128, smooth(0, 6, i)), d = 14 + i * 1.6, c = [V(e * 20, y, -118), V(e * w * 0.55, y - d * 0.3, -132), V(e * w * 0.93, y - d * 1.5, -88), V(e * w, y - d * 2.6, -20), V(e * w * 0.86, y - d * 3.4, 50), V(e * w * 0.5, y - d * 3.3, 92)];
    const cp = new Path(c, c.map(() => 1)); vol(skinGeom(cp, 0, cp.length, () => 4.2, { radial: 10, step: 9, caps: true }), 0.0125);
  }
  for (const [g, mu, m] of pelvisAndFemurs()) vol(g, mu).scale.x = m;                                                                          // hip bones, sacrum, femurs

  // ---------------------------------------------------------------- contrast medium: closed blocks of blood pool, each with its own iodine density
  const pools = {};                                                                      // name -> { front, str (3D), blocks:[{mat, x}] }
  const pool = (name, cp, s0, s1, n, rf, o = {}) => {
    const q = pools[name] = { front: { value: -1 }, str: { value: 0 }, soft: o.soft || 0, blocks: [], on: false, objs: [] };                  // soft: share of the length over which the near end fades in
    for (let i = 0; i < n; i++) { const a = lerp(s0, s1, i / n), b = lerp(s0, s1, (i + 1) / n), m = vol(skinGeom(cp, a, b, rf, { radial: o.radial ?? 40, step: o.step ?? 2.5, caps: true, centre: o.centre, group: o.group }), 0, true, true); m.userData.show = false; q.blocks.push({ mat: m.userData.matFlu, x0: i / n, x1: (i + 1) / n, m }); }
    const g3 = skinGeom(cp, s0, s1, (s, az) => rf(s, az) * 0.985, { radial: o.radial ?? 40, step: o.step ?? 2.5, centre: o.centre, group: o.group }), m3 = mesh(g3, glow(q), null, { order: 1, show: false }); q.objs.push(m3); return q;
  };
  pool('root', path, lm.ann, lm.ann - 34, 5, (s, az) => rad(s, az) - 0.25, { group: beatW, radial: 54, step: 2 });
  pool('asc', path, lm.ann - 34, lm.archStart - 30, 14, (s, az) => rad(s, az) - 0.25, { centre: cen, group: beatW });
  pool('lv', path, lm.ann, path.length + 4, 6, (s, az) => rad(s, az) - 0.25, { group: one });
  for (const k in coro) pool(k, coro[k], 0, coro[k].length, 6, (s) => coro[k].radius(s), { radial: 12, step: 2, group: one });
  pool('iliac', fem, fem.length - 2, 95, 22, (s) => fem.radius(s) - 0.1, { radial: 22, group: () => 0, soft: 0.1 }); pool('iliacL', left, 6, left.length - 6, 12, (s) => left.radius(s) - 0.1, { radial: 20, group: () => 0, soft: 0.09 });   // from the bifurcation down, the way blood flows
  { const base = F.pt(214, 12.6, -2), dir = F.n.clone().negate().addScaledVector(F.dir(214), -0.25).normalize(), cp = new Path([base.clone().addScaledVector(dir, -5), base, base.clone().addScaledVector(dir, 12), base.clone().addScaledVector(dir, 26)], [0.8, 1.2, 2.6, 4]); pool('jet', cp, 0, cp.length, 4, (s) => cp.radius(s), { radial: 14, step: 2, group: one }); }  // leak beside the valve
  const setPool = (name, front, dens, str3, thin = 0) => { // front: how far along the vessel the bolus has travelled (0..1.4), dens: attenuation per mm
    const q = pools[name], on = dens > 1e-5 && front > 0; q.front.value = front; q.str.value = str3; if (on !== q.on) { q.on = on; for (const b of q.blocks) b.m.userData.show = on; for (const o of q.objs) o.userData.show = on; }
    if (on) { const at = (x) => dens * smooth(front, front - 0.22, x) * (q.soft ? smooth(0, q.soft, x) : 1) * (1 - thin * x); for (const b of q.blocks) { b.mat.uniforms.uMu.value = at(b.x0); b.mat.uniforms.uMuE.value = at(b.x1); b.m.userData.show = at(b.x0) + at(b.x1) > 1e-6; } }   // it thins out downstream
  };

  // ---------------------------------------------------------------- light
  scene.add(new THREE.HemisphereLight(0xe8eeff, 0x4a2c2a, 0.5));
  const key = new THREE.DirectionalLight(0xfff1e2, 1.75); key.position.set(220, 320, 420); scene.add(key);
  const fill = new THREE.DirectionalLight(0xa8c4ff, 0.55); fill.position.set(-320, -80, 160); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 0.9); rim.position.set(-140, 300, -280); scene.add(rim);
  for (const l of [key, fill, rim]) scene.add(l.target);
  return { scene, reg, rootGroup, cuspMeshes, colors, setCusps, setPool, pools, lights: { key, fill, rim } };
}
const DEV_GAP = 5.6;                                   // mm between the axis of the delivery system and the pigtail beside it
function beatStd(o) { const m = new THREE.MeshStandardMaterial(o); m.onBeforeCompile = (sh) => { sh.uniforms.uBeat = U.beat; sh.vertexShader = 'attribute float aW; uniform vec3 uBeat;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += uBeat*aW;'); }; m.customProgramCacheKey = () => 'beatStd'; return m; }
function beatFlu(att, soft) { const m = fluTube(att, soft); m.uniforms.uBeat = U.beat; m.vertexShader = 'attribute float aW; uniform vec3 uBeat; varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position + uBeat*aW,1.0); }'; return m; }
