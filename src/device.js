// FlexNav delivery system (named parts) + the Navitor Vision valve, built from the published geometry (physics.js: PUBLISHED / GEOMETRY) and IFU figures 2 and 3:
// 36-cell nitinol lattice (4 rows of 9), nine crown peaks, three retainer tabs in line with the commissures, NaviSeal inner and outer cuffs, three pericardial
// leaflets, three 1.5 mm Vision markers 3 mm above the inflow edge, one under each commissure.
import * as THREE from 'three';
import { D2R, clamp, lerp, smooth } from './util.js';
import { anatMat, fluMat, fluTube } from './scene.js';
import { Centreline, CL } from './centreline.js';
import { VarTube } from './tube.js';
import { R_ANN, sinusProfile, lvProfile } from './anatomy.js';
import * as PH from './physics.js';

const G = PH.GEOMETRY, PUB = PH.PUBLISHED;
// capsule OD 6.3 mm (IFU, FlexNav LG). Lcap = crimped stent + tabs + retainer, rounded up.
export const DEV = { noseL: 22, Lv: G.freeLen, Lcap: Math.ceil(G.crimpLen + G.tabMm + 5), Rn: PUB.capsuleOdMm / 2, Rshaft: 2.3, Rsheath: PUB.capsuleOdMm / 2 - 0.1, Rinner: 1.2, total: 1000, seg: 4,
  rCrimp: G.rCrimp, capWall: 0.4, strutW: 0.42, strutT: 0.32, markerU: PUB.markerHeightMm, markerD: 1.5, cells: PUB.inflowStruts, commAz: [0, 120, 240], tabAz: [0, 120, 240] };
export const PARTS = {
  frame: { name: 'Nitinol frame', info: '36 cells in four rows of nine. It springs open by itself as the capsule is pulled back, inflow end first.' },
  cuff: { name: 'NaviSeal cuff', info: 'Fabric inside and outside the frame. The outer cuff fills gaps against the calcified annulus to reduce leak.' },
  leaflets: { name: 'Pericardial leaflets', info: 'Three bovine leaflets inside the annulus. They work as soon as they are out of the capsule.' },
  visionMarkers: { name: 'Vision markers', info: 'Three tantalum dots, 3 mm above the inflow edge, one under each commissure. They show depth and rotation on fluoroscopy.' },
  posts: { name: 'Commissure posts', info: 'Three slotted plates that hold the leaflet commissures. Line them up with the native commissures to keep the coronaries easy to reach.' },
  tabs: { name: 'Retainer tabs', info: 'Three tabs on the crown, in line with the commissures. They hold the valve to the system until the capsule is fully back.' },
  capsule: { name: 'Valve capsule', info: 'Covers the crimped valve (6.3 mm across). The deployment wheel pulls it back.' },
  capsuleMarker: { name: 'Capsule marker band', info: 'Radiopaque ring at the mouth of the capsule. It shows how far the valve is uncovered.' },
  innerMarker: { name: 'Inner shaft marker', info: 'Line this band up with the annulus before you deploy.' },
  innerShaft: { name: 'Inner shaft and retainer', info: 'The valve rides on the inner shaft. The three tabs sit in the retainer.' },
  nosecone: { name: 'Nosecone', info: 'Soft radiopaque tip that follows the wire. It is closed again with the macro slide, never with the deployment wheel.' },
  outerShaft: { name: 'Outer shaft', info: 'Carries your push, pull and rotation. A stability layer lets it slide inside the integrated sheath.' },
  sheath: { name: 'Integrated sheath', info: 'Hydrophilic sheath that comes with the system, so no larger separate sheath is needed.' },
};

const rndTex = (() => { let a = 77; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
// woven polyester: drawn on a canvas, no network
function weaveTexture() {
  if (typeof document === 'undefined') return null; const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const ctx = c.getContext('2d'); ctx.fillStyle = '#eceae4'; ctx.fillRect(0, 0, n, n);
  for (let y = 0; y < n; y += 4) for (let x = 0; x < n; x += 4) { const over = ((x >> 2) + (y >> 2)) % 2 === 0, v = 216 + (over ? 22 : 0) + Math.round((rndTex() - 0.5) * 12); ctx.fillStyle = `rgb(${v},${v - 1},${v - 6})`; ctx.fillRect(x, y, 4, 4); ctx.fillStyle = 'rgba(0,0,0,0.09)'; if (over) ctx.fillRect(x, y + 3, 4, 1); else ctx.fillRect(x + 3, y, 1, 4); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(16, 2); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t;
}
function pericardiumTexture() {
  if (typeof document === 'undefined') return null; const n = 256, c = document.createElement('canvas'); c.width = c.height = n; const ctx = c.getContext('2d'); ctx.fillStyle = '#eadfb8'; ctx.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) { const x = rndTex() * n, y = rndTex() * n, r = 4 + rndTex() * 14, g = ctx.createRadialGradient(x, y, 0, x, y, r), k = rndTex() < 0.5 ? 'rgba(200,180,130,0.16)' : 'rgba(255,250,235,0.16)'; g.addColorStop(0, k); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, 2 * r, 2 * r); }
  for (let i = 0; i < 110; i++) { ctx.strokeStyle = 'rgba(186,166,116,0.13)'; ctx.lineWidth = 0.6 + rndTex(); ctx.beginPath(); const x = rndTex() * n, y = rndTex() * n; ctx.moveTo(x, y); ctx.bezierCurveTo(x + 20, y - 10 + rndTex() * 20, x + 40, y + 10 - rndTex() * 20, x + 70, y); ctx.stroke(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 1); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let weaveT = null; const weave = () => weaveT || (weaveT = weaveTexture());
const phys = (o) => { const m = new THREE.MeshPhysicalMaterial(o); m.side = THREE.DoubleSide; return m; };
const NPROF = 8;                                             // strut cross-section: rounded rectangle
const PROF = Array.from({ length: NPROF }, (_, i) => { const a = (i + 0.5) / NPROF * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = Math.pow(c ** 4 + s ** 4, 0.25), x = c / k, y = s / k, nx = x ** 3, ny = y ** 3, l = Math.hypot(nx, ny); return [x, y, nx / l, ny / l]; });

export class Device {
  constructor(scene, reg, F, P) {
    this.scene = scene; this.reg = reg; this.F = F; this.P = P; this.path = P.path; this.lm = P.lm;
    this.parts = {}; for (const k in PARTS) this.parts[k] = [];
    this.hl = null; this.t = 0; this.heave = 0;
    // ---------------- materials (3D view) ----------------
    const metal = (color, rough) => phys({ color, roughness: rough, metalness: 1.0, envMapIntensity: 1.25 });
    this.matA = {
      sheath: phys({ color: 0x3b86dd, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2, transparent: true, opacity: 0.72 }),
      outerShaft: phys({ color: 0x2c65c4, roughness: 0.36, clearcoat: 0.6, transparent: true, opacity: 0.78 }),
      capsule: phys({ color: 0x3a444f, roughness: 0.28, clearcoat: 0.9, clearcoatRoughness: 0.18, transparent: true, opacity: 0.42 }),
      innerShaft: phys({ color: 0xe8e2cf, roughness: 0.45 }), retCone: phys({ color: 0xf7f8fa, roughness: 0.4 }), retainer: metal(0xc6ccd4, 0.28),
      nosecone: phys({ color: 0xffffff, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.2, transparent: true, opacity: 0.86 }), noseRim: new THREE.MeshBasicMaterial({ color: 0x141c28, transparent: true, opacity: 0.55, side: THREE.BackSide }), tipHole: anatMat(0x04100e, 1),
      capsuleMarker: metal(0x4b7fd6, 0.32), innerMarker: metal(0xe0a052, 0.28), vision: metal(0x5f646b, 0.35), visionCross: metal(0xc9ced6, 0.25), posts: metal(0xd9dee6, 0.26), stitch: phys({ color: 0xfdfcf7, roughness: 0.8 }),
      cuff: phys({ color: 0xd9d6cd, roughness: 0.95, envMapIntensity: 0.6, sheen: 0.35, sheenRoughness: 0.7, sheenColor: new THREE.Color(0xffffff), transparent: true, opacity: 0.93, map: weave(), bumpMap: weave(), bumpScale: 1.6 }),
      cuffIn: phys({ color: 0xd2cfc6, roughness: 0.95, envMapIntensity: 0.6, sheen: 0.25, sheenColor: new THREE.Color(0xffffff), transparent: true, opacity: 0.95, map: weave(), bumpMap: weave(), bumpScale: 1.4 }),
      leaflets: phys({ color: 0xe6d9ac, envMapIntensity: 0.7, roughness: 0.5, sheen: 0.45, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xfff3d6), clearcoat: 0.3, clearcoatRoughness: 0.4, map: pericardiumTexture() }),
      frame: metal(0xd7dce3, 0.24), tabs: metal(0xe6eaf0, 0.2),
    };
    this.cl = new Centreline(F, P.path);
    const addM = (id, geo, anat, flu, order = 0) => { const m = new THREE.Mesh(geo, anat || flu); m.userData.part = id; m.renderOrder = order; scene.add(m); reg.add(m, { anat, flu, group: 'device' }); this.parts[id].push(m); return m; };
    const tube = (id, maxRings, anat, flu, radial = 16, order = 0) => { const t = new VarTube(maxRings, radial); addM(id, t.geo, anat, flu, order).userData.tube = t; return t; };
    this.tSheath = tube('sheath', 520, this.matA.sheath, fluTube(0.05, 0.45), 16, 6);
    this.tShaft = tube('outerShaft', 40, this.matA.outerShaft, fluTube(0.07, 0.4), 16, 6);
    this.tInner = tube('innerShaft', 70, this.matA.innerShaft, fluTube(0.1, 0.4));
    this.tRetCone = tube('innerShaft', 12, this.matA.retCone, fluTube(0.05, 0.4)); this.tRet = tube('innerShaft', 12, this.matA.retainer, fluTube(0.3, 0.4));
    this.tCap = tube('capsule', 70, this.matA.capsule, fluTube(0.1, 0.25), 24, 8);
    this.tNose = tube('nosecone', 60, this.matA.nosecone, fluTube(0.2, 0.3), 24, 7); this.tNoseRim = tube('nosecone', 60, this.matA.noseRim, null, 24, 5);
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 24, 1, false);
    this.tipHole = addM('nosecone', cyl, this.matA.tipHole, null, 9); this.capMarker = addM('capsuleMarker', cyl, this.matA.capsuleMarker, fluMat(0.55), 9); this.innerMarker = addM('innerMarker', cyl, this.matA.innerMarker, fluMat(0.5), 4);
    this.vision = [0, 1, 2].map(() => addM('visionMarkers', cyl, this.matA.vision, fluMat(0.75), 5));
    const bar = new THREE.BoxGeometry(1, 1, 1); this.visionCross = [0, 1, 2].map(() => [addM('visionMarkers', bar, this.matA.visionCross, null, 5), addM('visionMarkers', bar, this.matA.visionCross, null, 5)]);
    this.crimpBody = new VarTube(40, 12); addM('frame', this.crimpBody.geo, null, fluTube(0.09, 0.55));
    // ---------------- lattice ----------------
    this.buildLattice();
    { const nv = this.ringN * NPROF; this.sPos = new Float32Array(nv * 3); this.sNor = new Float32Array(nv * 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(this.sNor, 3).setUsage(THREE.DynamicDrawUsage));
      const idx = []; for (const e of this.edges) for (let i = 0; i < e.ns; i++) for (let j = 0; j < NPROF; j++) { const a = (e.r0 + i) * NPROF + j, b = (e.r0 + i) * NPROF + (j + 1) % NPROF, c = a + NPROF, d = b + NPROF; idx.push(a, c, b, b, c, d); } g.setIndex(idx);
      this.struts = addM('frame', g, this.matA.frame, fluTube(0.2, 0.35), 3); }
    const inst = (id, count, geo, anat, flu, order = 3) => { const m = new THREE.InstancedMesh(geo, anat, count); m.userData.part = id; m.renderOrder = order; scene.add(m); reg.add(m, { anat, flu, group: 'device' }); this.parts[id].push(m); return m; };
    const sph = new THREE.SphereGeometry(1, 12, 10);
    this.eyelets = inst('frame', DEV.cells * 2, sph, this.matA.frame, fluMat(0.12));                        // the split foot of each of the nine inflow points
    { const s = new THREE.Shape(); const w = 1.05, h = 2.05, r = 0.45; s.moveTo(-w + r, -h); s.lineTo(w - r, -h); s.quadraticCurveTo(w, -h, w, -h + r); s.lineTo(w, h - r); s.quadraticCurveTo(w, h, w - r, h); s.lineTo(-w + r, h); s.quadraticCurveTo(-w, h, -w, h - r); s.lineTo(-w, -h + r); s.quadraticCurveTo(-w, -h, -w + r, -h);
      const hole = (x, y, a, b) => { const q = new THREE.Path(); q.moveTo(x - a, y - b); q.lineTo(x - a, y + b); q.lineTo(x + a, y + b); q.lineTo(x + a, y - b); q.closePath(); s.holes.push(q); }; for (const x of [-0.42, 0.42]) for (const y of [0.15, 1.2]) hole(x, y, 0.26, 0.36); hole(0, -1.12, 0.62, 0.36);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 6 }); g.translate(0, 0, -0.18); this.cafs = inst('posts', 3, g, this.matA.posts, fluMat(0.16)); }
    this.tabDisc = inst('tabs', 3, new THREE.CylinderGeometry(1, 1, 1, 24), this.matA.tabs, fluMat(0.3)); this.tabNeck = inst('tabs', 3, new THREE.CylinderGeometry(1, 1, 1, 10), this.matA.tabs, fluMat(0.2));
    this.stitches = inst('cuff', this.stitchAt.length, new THREE.CapsuleGeometry(0.5, 1, 3, 8), this.matA.stitch, null, 4);
    const dyn = (id, nu, nv, a, f, order) => {
      const g = new THREE.BufferGeometry(), pos = new Float32Array((nu + 1) * (nv + 1) * 3), uv = new Float32Array((nu + 1) * (nv + 1) * 2), idx = []; g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { const q = (i * (nv + 1) + j) * 2; uv[q] = i / nu; uv[q + 1] = j / nv; } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const p = i * (nv + 1) + j, q = p + nv + 1; idx.push(p, q, p + 1, q, q + 1, p + 1); } g.setIndex(idx);
      const m = addM(id, g, a, f, order); Object.assign(m.userData, { pos, nu, nv, show: false }); return m;
    };
    this.cuff = dyn('cuff', 108, 10, this.matA.cuff, fluMat(0.022), 5); this.cuffIn = dyn('cuff', 108, 8, this.matA.cuffIn, fluMat(0.016), 2);
    this.leaf = [0, 1, 2].map(() => dyn('leaflets', 28, 14, this.matA.leaflets, fluMat(0.02), 1));
    this.wireTube = new VarTube(1100, 8); const wm = phys({ color: 0xdfe6ef, roughness: 0.25, metalness: 1, envMapIntensity: 1.2 });
    this.wireMesh = new THREE.Mesh(this.wireTube.geo, wm); this.wireMesh.renderOrder = 4; scene.add(this.wireMesh); reg.add(this.wireMesh, { anat: wm, flu: fluTube(0.24, 0.35), group: 'device' }); this.wireKey = '';
    const pN = F.dir(F.cuspAz.NCC).multiplyScalar(R_ANN), pL = F.dir(F.cuspAz.LCC).multiplyScalar(R_ANN);
    this.wt = pN.clone().sub(pL); this.wtLen = this.wt.length(); this.wt.normalize(); this.pN = pN; this.pL = pL;
    this.zTab = new Float32Array(97); this.eTab = new Float32Array(97); this.fTab = new Float64Array(97 * 12); this.depthNow = 0; this.inRootNow = false;
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3(); this._c = new THREE.Vector3(); this.latKey = '';
  }

  // Lattice in expanded coordinates (u = mm above the inflow edge, psi = degrees from commissure 0). Every node row is a short bridge where two struts run together.
  buildLattice() {
    const N = DEV.cells, step = 360 / N, edges = []; let ring = 0; const add = (e) => { e.r0 = ring; ring += e.ns + 1; edges.push(e); return e; };
    this.rowPsi = [step / 2, 0, step / 2, 0, step / 2, 0];                                  // rows 1, 3, 5 line up with the commissures
    for (let r = 0; r < 5; r++) for (let i = 0; i < N; i++) { const psi = this.rowPsi[r] + i * step; for (const d of [-1, 1]) add({ row: r, u0: G.rows[r][1], u1: G.rows[r + 1][0], psi0: psi, dpsi: d * step / 2, ns: r < 3 ? 9 : 11, w: 1 }); }
    for (let r = 1; r < 5; r++) for (let i = 0; i < N; i++) { const psi = this.rowPsi[r] + i * step, comm = r === 3 && i % 3 === 0; if (comm) continue; add({ row: r, bridge: true, u0: G.rows[r][0], u1: G.rows[r][1], psi0: psi, dpsi: 0, ns: 1, w: 1.9 }); }
    this.edges = edges; this.ringN = ring; this.diagonals = edges.filter(e => !e.bridge).length;
    this.cellRows = 4; this.cellCount = 4 * N;                                              // closed cells: between rows 0-2, 1-3, 2-4 and 3-5
    // stitches that fix the inner cuff to the struts around each commissure triangle
    this.stitchAt = []; for (const e of edges) if (!e.bridge && (e.row === 1 || e.row === 2)) { const end = ((e.psi0 + e.dpsi) % 120 + 120) % 120; if (e.row === 2 && end !== 0) continue; for (let k = 1; k <= 5; k++) this.stitchAt.push([e, k / 6]); }
  }
  strutPsi(e, t, r, w) { // the struts leave and join the bridges side by side, so the cells have the rounded almond shape of the real frame
    if (!e.dpsi) return e.psi0; const s = Math.sign(e.dpsi), off = w * 0.98 / (Math.max(r, 1) * D2R); return e.psi0 + e.dpsi * 0.5 * (1 - Math.cos(Math.PI * t)) + s * off * (1 - smooth(0, 0.28, t)) - s * off * smooth(0.72, 1, t);
  }
  // ---------------- per-frame axial tables ----------------
  // e(u): how far the material at expanded height u has opened (0 crimped .. 1 free); z(u): its axial distance from the inflow edge (crimped parts are longer)
  buildAxial(rMm) {
    const zT = this.zTab, eT = this.eTab; let z = 0, prevS = 1;
    for (let i = 0; i <= 96; i++) { const u = i * 0.5, e = this.rel ? 1 : PH.sectionExpansion(PH.crimpCoord(u), rMm); eT[i] = e; const s = lerp(PH.stretchAt(u), 1, e); if (i) z += 0.5 * (s + prevS) / 2; prevS = s; zT[i] = z; }
  }
  eAt(u) { const f = clamp(u * 2, 0, 96), i = Math.floor(f), t = f - i; return lerp(this.eTab[i], this.eTab[Math.min(96, i + 1)], t); }
  zAt(u) { if (u <= 0) return u; const f = clamp(u * 2, 0, 96), i = Math.floor(f), t = f - i, z = lerp(this.zTab[i], this.zTab[Math.min(96, i + 1)], t); return u > 48 ? z + (u - 48) : z; }
  wallAt(u) { const z = u - this.depthNow; return z < 0 ? lvProfile(z)[0] + 0.5 * (1 - smooth(0, 9, -z)) : z > 46 ? 16.2 : sinusProfile(z)[0] + 0.5 * (1 - smooth(0, 7, z)); }   // narrowest wall radius at that height
  // radius of the open frame in the patient: free radius, held by the annulus and by the aorta above the commissures
  rSitu(u) { const free = PH.freeRadius(u); return this.inRootNow ? Math.min(free, this.wallAt(u) - 0.24) : free; }
  rAt(u) { return lerp(DEV.rCrimp - DEV.strutT, this.rSitu(u), this.eAt(u)); }
  capOuterR(u) { return (DEV.Rn - 0.25 * (1 - smooth(0, 1.6, u))) * (1 - (1 - (DEV.Rshaft + 0.5) / DEV.Rn) * smooth(DEV.Lcap - 5, DEV.Lcap, u)); }
  capInnerR(u) { return this.capOuterR(u) - DEV.capWall; }
  // centre and axes of the valve at height u, tabulated once per frame
  frameAt(u, C, E1, E2, T) {
    if (this.rel) { C.copy(this.vo).addScaledVector(this.va, u); E1.copy(this.ve1); E2.copy(this.ve2); T.copy(this.va); return; }
    const cl = this.cl, d = Math.min(CL.total - 3, Math.max(0, DEV.noseL + this.zAt(u))), w = this.bl * (1 - this.eAt(u)); cl.at(d, C);
    if (w > 1e-4) { cl.offsetAt(d, this._a); C.addScaledVector(this._a, -w); } cl.tan(d, T);
    if (w > 1e-4) { this.path.tan(this.sTipNow - d, this._a).negate(); T.multiplyScalar(1 - w).addScaledVector(this._a, w).normalize(); }
    this.path.e1(clamp(this.sTipNow - d, 0, this.path.length), E1); E1.addScaledVector(T, -E1.dot(T)).normalize(); E2.crossVectors(T, E1);
  }
  buildFrames() { const C = new THREE.Vector3(), E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), T = new THREE.Vector3(), f = this.fTab; for (let i = 0; i <= 96; i++) { this.frameAt(i * 0.5, C, E1, E2, T); const k = i * 12; f[k] = C.x; f[k + 1] = C.y; f[k + 2] = C.z; f[k + 3] = E1.x; f[k + 4] = E1.y; f[k + 5] = E1.z; f[k + 6] = E2.x; f[k + 7] = E2.y; f[k + 8] = E2.z; f[k + 9] = T.x; f[k + 10] = T.y; f[k + 11] = T.z; } }
  axis(u, C, R, T, psi) { // centre, radial direction at azimuth psi, axis direction
    const f = this.fTab, q = clamp(u * 2, 0, 96), i = Math.min(95, Math.floor(q)), t = q - i, a = i * 12, b = a + 12, m = 1 - t, over = u > 48 ? u - 48 : u < 0 ? u : 0, g = (k) => f[a + k] * m + f[b + k] * t;
    T.set(g(9), g(10), g(11)); C.set(g(0) + T.x * over, g(1) + T.y * over, g(2) + T.z * over); const c = Math.cos(psi * D2R), s = Math.sin(psi * D2R); R.set(g(3) * c + g(6) * s, g(4) * c + g(7) * s, g(5) * c + g(8) * s);
  }
  // world position on the valve at height u, azimuth psi (deg), radius r (default: frame radius at u)
  vp(u, psi, r, out) {
    if (typeof r !== 'number') { out = r; r = this.rAt(u); }
    const C = this._vc || (this._vc = new THREE.Vector3()), R = this._vr || (this._vr = new THREE.Vector3()), T = this._vt || (this._vt = new THREE.Vector3()); this.axis(u, C, R, T, psi); out.copy(C).addScaledVector(R, r);
    if (this.tiltK) { const c = Math.cos(psi * D2R) * r, s = Math.sin(psi * D2R) * r; out.addScaledVector(T, this.tiltK * (c * this.wtE1 + s * this.wtE2) - this.tiltOff); }
    return out;
  }
  setHighlight(id) { this.hl = id; }

  update(S, dt) {
    this.t += dt; const F = this.F, path = this.path, dv = S.dev, sTip = dv.sd ?? dv.s, fx = S.fx, f = dv.f;
    this.rel = !!(dv.released && dv.valveS != null); const rMm = PH.mmFromFraction(f); this.buildAxial(rMm);
    this.depthNow = dv.h || 0; this.inRootNow = S.phase >= 4 && (this.rel || Math.abs(S.sysZ()) < 60);   // a released valve stays held by the root
    const uMouth = this.rel ? 99 : PH.expandedCoord(rMm), zTop = this.zAt(G.freeLen) + G.tabMm, gap = f <= 0.02 ? (dv.gap || 0) : 0;
    const capEdge = DEV.noseL + gap + (f < 1 ? Math.min(this.zAt(Math.min(uMouth, 60)), zTop + 1.5) : (zTop + 1.5) * (1 - dv.macro)), capEnd = capEdge + DEV.Lcap; this.capEdgeNow = capEdge;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), mid = new THREE.Vector3(), dir = new THREE.Vector3();
    // ---------- delivery system along its smooth centreline (tip -> handle) ----------
    const cl = this.cl; cl.update(sTip, dv.lat, fx, dt, capEnd); this.tipPos = cl.at(0, this.tipPos || new THREE.Vector3());
    const ks = (d) => cl.kinkScale(d, fx, sTip), N = DEV.noseL;
    const noseR = (d) => { const body = lerp(0.95, 2.5, Math.pow(smooth(0, 1, d / 15.5), 0.85)), sh = lerp(body, DEV.Rn - 0.12, smooth(15, 17.2, d)); return sh * (0.72 + 0.28 * Math.sqrt(smooth(0, 1.5, d))) * (1 - 0.32 * smooth(N - 0.9, N, d) * (capEdge > N + 0.05 ? 1 : 0)); };
    this.tNose.fromCentreline(cl, 0, N, 0.5, noseR); this.tNoseRim.fromCentreline(cl, 0, N, 0.5, (d) => noseR(d) + 0.09);
    this.tInner.fromCentreline(cl, N, Math.max(N + 0.1, capEdge + 6), 1.5, () => DEV.Rinner);
    { const zr = N + (f < 1 || dv.macro < 1 ? this.zAt(G.freeLen) : 0) + 0.2, r1 = zr + 7.5, vis = zr < CL.total - 20 && (f < 1 || dv.macro < 0.9); this.tRetCone.fromCentreline(cl, zr - 6.5, vis ? zr - 0.4 : zr - 6.5, 1, (d) => lerp(DEV.Rinner + 0.05, 2.0, smooth(zr - 6.5, zr - 1, d))); this.tRet.fromCentreline(cl, zr - 0.4, vis ? r1 : zr - 0.4, 1, (d) => (d < zr + 2.4 && d > zr + 0.2 ? 1.75 : 2.2)); }
    this.tCap.fromCentreline(cl, capEdge, capEnd, 1.6, (d) => this.capOuterR(d - capEdge) * ks(d));
    this.tShaft.fromCentreline(cl, capEnd, capEnd + 14, 1.5, (d) => lerp(DEV.Rshaft + 0.5, DEV.Rshaft, smooth(0, 3, d - capEnd)) * lerp(1, DEV.Rsheath / DEV.Rshaft, smooth(8, 14, d - capEnd)) * ks(d));
    this.tSheath.fromCentreline(cl, capEnd + 14, DEV.total, 2, (d) => DEV.Rsheath * ks(d));
    const place = (mesh, d0, d1, r) => { cl.at(d0, a); cl.at(d1, b); mid.copy(a).add(b).multiplyScalar(0.5); dir.copy(b).sub(a); const len = dir.length(); q.setFromUnitVectors(up, dir.normalize()); m4.compose(mid, q, sc.set(r, len, r)); this.setM(mesh, m4); };
    place(this.tipHole, -0.1, 0.3, 0.62); place(this.capMarker, capEdge + 0.15, capEdge + 1.55, DEV.Rn + 0.1); place(this.innerMarker, N + 0.1, N + 1.5, DEV.Rinner + 0.28);
    // ---------- where the valve sits ----------
    this.bl = smooth(0.3, 0.8, f); this.sTipNow = sTip; const roll = dv.roll + dv.drift; this.rollNow = roll;
    if (this.rel) { const lift = S.rootDelta || 0; this.vo = path.pos(dv.valveS, new THREE.Vector3()).addScaledVector(F.n, lift); this.va = path.tan(dv.valveS, new THREE.Vector3()).negate(); this.ve1 = path.e1(dv.valveS, new THREE.Vector3()); this.ve1.addScaledVector(this.va, -this.ve1.dot(this.va)).normalize(); this.ve2 = new THREE.Vector3().crossVectors(this.va, this.ve1); }
    const tilt = dv.tilt * smooth(0.35, 0.8, f); this.tiltK = tilt / Math.max(this.wtLen, 1); this.wtE1 = this.wt.dot(F.ex); this.wtE2 = this.wt.dot(F.ey); this.tiltOff = this.tiltK * (this.pN.dot(F.ex) * this.wtE1 + this.pN.dot(F.ey) * this.wtE2);
    this.buildFrames(); const vo = this.vo2 || (this.vo2 = new THREE.Vector3()); vo.set(this.fTab[0], this.fTab[1], this.fTab[2]); if (!this.rel) this.vo = vo;
    const beat = this.heartPhase(S), key = [rMm.toFixed(3), sTip.toFixed(2), roll.toFixed(2), dv.h?.toFixed(2), tilt.toFixed(2), this.rel, dv.lat.toFixed(2), this.inRootNow, fx ? fx.t.toFixed(2) : 0].join();
    const moved = key !== this.latKey || (this.rel && Math.abs((S.rootDelta || 0) - this.heave) > 0.01); this.latKey = key; this.heave = S.rootDelta || 0; const shown = uMouth;
    if (moved) { this.updateLattice(roll); this.updateDetails(roll); this.crimpBody.fromCentreline(cl, Math.max(capEdge, N), f < 1 ? N + zTop : Math.max(capEdge, N), 2, () => DEV.rCrimp); }
    if (moved || dv.released) this.updateFabric(dv, roll, beat, shown);
    this.updateWire(S);
    if (this.hl || this._hlWas) { const pulse = 0.5 + 0.5 * Math.sin(this.t * 6), done = new Set(); for (const id in this.parts) for (const o of this.parts[id]) { const m = o.userData.matAnat; if (!m || !m.emissive || (done.has(m) && this.hl !== id)) continue; done.add(m); const base = m.userData.em || (m.userData.em = m.emissive.clone()); if (this.hl === id) m.emissive.setRGB(0.42 + 0.3 * pulse, 0.36 + 0.26 * pulse, 0.05); else m.emissive.copy(base); } this._hlWas = this.hl; }
  }
  setM(mesh, m) { mesh.matrix.copy(m); mesh.matrixAutoUpdate = false; mesh.matrixWorld.copy(m); mesh.matrixWorldNeedsUpdate = false; }

  // swept struts: one rounded-rectangle ribbon per strut, no visible joints
  updateLattice(roll) {
    const pos = this.sPos, nor = this.sNor, C = this._a, R = this._b, T = this._c, P0 = new THREE.Vector3(), P1 = new THREE.Vector3(), P2 = new THREE.Vector3(), tan = new THREE.Vector3(), rad = new THREE.Vector3(), side = new THREE.Vector3(); const cen = this._cen || (this._cen = Array.from({ length: 12 }, () => new THREE.Vector3())), hwA = this._hw || (this._hw = new Float32Array(12)), psA = this._ps || (this._ps = new Float32Array(12));
    for (const e of this.edges) {
      for (let i = 0; i <= e.ns; i++) { const t = i / e.ns, u = lerp(e.u0, e.u1, t), o = this.eAt(u), r = this.rAt(u), hw = DEV.strutW / 2 * lerp(0.78, 1, o); hwA[i] = hw * e.w; const psi = roll + this.strutPsi(e, t, r, hw); psA[i] = psi; this.vp(u, psi, r, cen[i]); }
      for (let i = 0; i <= e.ns; i++) {
        P0.copy(cen[Math.max(0, i - 1)]); P1.copy(cen[i]); P2.copy(cen[Math.min(e.ns, i + 1)]); tan.copy(P2).sub(P0).normalize(); const u = lerp(e.u0, e.u1, i / e.ns); this.axis(u, C, R, T, psA[i]); rad.copy(R).addScaledVector(tan, -R.dot(tan)).normalize(); side.crossVectors(tan, rad);
        const w = hwA[i], h = DEV.strutT / 2; let k = (e.r0 + i) * NPROF * 3; for (let j = 0; j < NPROF; j++, k += 3) { const [x, y, nx, ny] = PROF[j]; pos[k] = P1.x + side.x * x * w + rad.x * y * h; pos[k + 1] = P1.y + side.y * x * w + rad.y * y * h; pos[k + 2] = P1.z + side.z * x * w + rad.z * y * h; nor[k] = side.x * nx + rad.x * ny; nor[k + 1] = side.y * nx + rad.y * ny; nor[k + 2] = side.z * nx + rad.z * ny; }
      }
    }
    const g = this.struts.geometry; g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }
  // commissure plates, retainer tabs, inflow feet, Vision markers, stitches
  updateDetails(roll) {
    const m = new THREE.Matrix4(), C = new THREE.Vector3(), R = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), basis = (X, Y, Z, at) => { m.makeBasis(X, Y, Z); m.setPosition(at); return m; }, v = (a, k) => a.clone().multiplyScalar(k);
    const at = (u, psi) => { this.axis(u, C, R, T, psi); S.crossVectors(T, R).normalize(); };
    for (let k = 0; k < 3; k++) {
      const psi = roll + DEV.commAz[k], uc = (G.rows[3][0] + G.rows[3][1]) / 2, e = this.eAt(uc); this.vp(uc, psi, p); at(uc, psi); this.cafs.setMatrixAt(k, basis(v(S, lerp(0.62, 1, e)), v(T, (G.rows[3][1] - G.rows[3][0] + 0.5) / 4.1), v(R, 1), p));
      const et = this.eAt(47.5), rT = this.rAt(48), flat = lerp(0.62, 1, et); this.vp(48.1, psi, rT, p); this.vp(48 + G.tabMm - 1.0, psi, rT + 0.1 * et, q); at(48, psi); S.crossVectors(T, R).normalize(); this.tabNeck.setMatrixAt(k, basis(v(S, 0.3), q.clone().sub(p).addScaledVector(T, 0.3), v(R, 0.2), p.clone().lerp(q, 0.5)));
      this.tabDisc.setMatrixAt(k, basis(v(S, 1.02 * flat), v(R, 0.4), v(T, 1.02), q));
      const um = DEV.markerU, em = this.eAt(um), rm = this.rAt(um) + 0.3 * em, rd = DEV.markerD / 2; this.vp(um, psi, rm, p); at(um, psi); this.setM(this.vision[k], basis(v(S, rd * lerp(0.7, 1, em)), v(R, 0.22), v(T, -rd), p)); p.addScaledVector(R, 0.13);
      this.setM(this.visionCross[k][0], basis(v(S, rd * 1.7 * lerp(0.7, 1, em)), v(T, 0.2), v(R, 0.05), p)); this.setM(this.visionCross[k][1], basis(v(S, 0.2), v(T, rd * 1.7), v(R, 0.05), p));
    }
    let n = 0; for (let i = 0; i < DEV.cells; i++) for (const d of [-1, 1]) { const psi = roll + this.rowPsi[0] + i * 40, r = this.rAt(0), e = this.eAt(0); this.vp(-0.28, psi + d * 0.36 * lerp(0.6, 1, e) / (r * D2R), r, p); at(0, psi); this.eyelets.setMatrixAt(n++, basis(v(S, 0.34 * lerp(0.6, 1, e)), v(T, 0.42), v(R, 0.26), p)); }
    n = 0; for (const [e, t] of this.stitchAt) { const u = lerp(e.u0, e.u1, t), o = this.eAt(u), r = this.rAt(u), hw = DEV.strutW / 2, psi = roll + this.strutPsi(e, t, r, hw); this.vp(u, psi, r, p); this.vp(lerp(e.u0, e.u1, t + 0.04), roll + this.strutPsi(e, t + 0.04, r, hw), q); q.sub(p).normalize(); at(u, psi); const X = S.crossVectors(q, R).normalize(); this.stitches.setMatrixAt(n++, basis(v(q, 0.3 * o + 1e-4), v(X, 0.36 * o + 1e-4), v(R, 0.52 * o + 1e-4), p)); }
    for (const o of [this.cafs, this.tabDisc, this.tabNeck, this.eyelets, this.stitches]) o.instanceMatrix.needsUpdate = true;
  }
  innerTop(psi) { const x = ((psi % 40) + 40) % 40, near = ((psi % 120) + 120) % 120, comm = near < 20 || near > 100; // upper edge of the inner cuff: follows the stitched struts, a triangle up to every commissure
    const t = Math.abs(x - 20) / 20, k = 0.5 * (1 - Math.cos(Math.PI * t)); return comm ? lerp(G.rows[2][1], G.rows[3][0], k) : lerp(G.rows[2][0], G.rows[1][1], k); }
  updateFabric(dv, roll, beat, shown) {
    const v = new THREE.Vector3(), fill = dv.sealed ? 0.6 + 0.4 * beat.diastole : 0.5, free = !this.inRootNow;
    const finish = (m, wrap) => { const g = m.geometry; g.attributes.position.needsUpdate = true; g.computeVertexNormals(); if (wrap) { const n = g.attributes.normal, nv = m.userData.nv, last = m.userData.nu * (nv + 1); for (let j = 0; j <= nv; j++) { const x = n.getX(j) + n.getX(last + j), y = n.getY(j) + n.getY(last + j), z = n.getZ(j) + n.getZ(last + j), l = Math.hypot(x, y, z) || 1; n.setXYZ(j, x / l, y / l, z / l); n.setXYZ(last + j, x / l, y / l, z / l); } } };
    { const m = this.cuff, { pos, nu, nv } = m.userData; let k = 0; m.userData.show = shown > 1.2; // outer cuff: sewn at the inflow edge and at the first node row, open pockets in between
      if (m.userData.show) { for (let i = 0; i <= nu; i++) { const psi = i * 360 / nu, x = ((psi % 40) + 40) % 40, tri = Math.abs(x - 20) / 20, node = tri * tri * (3 - 2 * tri), top = lerp(8.5, PUB.cuffHeightMm - 0.1, node);
        for (let j = 0; j <= nv; j++) { const t = j / nv, u = 0.15 + (top - 0.15) * t, e = this.eAt(u); let bag = (2.1 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.02)), 0.8) + (1 - node) * 1.1 * smooth(0.55, 1, t)) * fill * 1.6 * lerp(0.86, 1, 1 - node); let r = this.rAt(u) + 0.28 + bag * e; if (!free) r = Math.min(r, this.wallAt(u) + 0.02); this.vp(u, roll + psi, Math.max(r, this.rAt(u) + 0.12), v); pos[k++] = v.x; pos[k++] = v.y; pos[k++] = v.z; } } finish(m, true); } }
    { const m = this.cuffIn, { pos, nu, nv } = m.userData; let k = 0; m.userData.show = shown > 1.2; if (m.userData.show) { for (let i = 0; i <= nu; i++) { const psi = i * 360 / nu, top = this.innerTop(psi); for (let j = 0; j <= nv; j++) { const u = 0.1 + (top - 0.1) * j / nv, e = this.eAt(u); this.vp(u, roll + psi, this.rAt(u) - 0.2 * e, v); pos[k++] = v.x; pos[k++] = v.y; pos[k++] = v.z; } } finish(m, true); } }
    // leaflets: sewn to the inner cuff, closed they meet along three lines, open they lie back near the frame
    const open = dv.released ? dv.leafOpen * beat.systole : (dv.leafOpen || 0), A = new THREE.Vector3(), E = new THREE.Vector3(), B = new THREE.Vector3(), O = new THREE.Vector3(), Cx = new THREE.Vector3(), Rx = new THREE.Vector3(), Tx = new THREE.Vector3();
    for (let l = 0; l < 3; l++) { const m = this.leaf[l], { pos, nu, nv } = m.userData; let k = 0; m.userData.show = shown > 9; if (!m.userData.show) continue; const base = DEV.commAz[l] + 60;
      for (let i = 0; i <= nu; i++) { const a = -1 + 2 * i / nu, aa = Math.abs(a), psi = base + 59.2 * a, uA = lerp(7.4, G.rows[3][0] + 0.6, Math.pow(aa, 2.1)), eA = this.eAt(uA), rA = this.rAt(uA) - 0.42 * eA; this.vp(uA, roll + psi, rA, A);
        const uFc = lerp(17.6, G.rows[3][0] + 1.6, Math.pow(aa, 1.7)), uFo = lerp(20.5, G.rows[3][0] + 1.6, aa * aa), eF = this.eAt(uFc), rW = this.rAt(uFc) - 0.45 * eF, close = aa < 1e-6 ? base : base + 59.7 * Math.sign(a); this.vp(uFc, roll + close, Math.max(0.02, rW * aa), E);   // closed: the free edge runs along the two lines where it meets its neighbours this.vp(uFo, roll + psi, rW * (0.9 + 0.1 * aa * aa), O); E.lerp(O, open);
        const uB = lerp(uA + 0.6, uFc, 0.12), rB = lerp(rA * 0.62, rA * 0.97, open); this.vp(lerp(uB, uA + 5, open), roll + lerp(lerp(psi, close, 0.35), psi, open), Math.max(0.3, lerp(rB, rA, aa * aa)), B);
        const crimp = lerp(0.4, 1, this.eAt(20)); for (let j = 0; j <= nv; j++) { const t = j / nv, w0 = (1 - t) * (1 - t), w1 = 2 * t * (1 - t), w2 = t * t; v.set(A.x * w0 + B.x * w1 + E.x * w2, A.y * w0 + B.y * w1 + E.y * w2, A.z * w0 + B.z * w1 + E.z * w2); if (crimp < 0.999) { this.axis(lerp(uA, uFc, t), Cx, Rx, Tx, 0); const ax = v.clone().sub(Cx), h = ax.dot(Tx); ax.addScaledVector(Tx, -h); const lim = Math.max(0.3, this.rAt(lerp(uA, uFc, t)) - 0.2), L = ax.length(); if (L > lim) v.copy(Cx).addScaledVector(Tx, h).addScaledVector(ax, lim / L); } pos[k++] = v.x; pos[k++] = v.y; pos[k++] = v.z; } }
      finish(m, false); }
  }
  // cardiac cycle: pacing rate from the sim, otherwise 72 a minute
  heartPhase(S) {
    const bpm = S.pacing === 'fast' ? 180 : S.pacing === '120' ? 120 : 72; this.beatT = (this.beatT || 0) + (this._lastT != null ? this.t - this._lastT : 0) * bpm / 60; this._lastT = this.t;
    const ph = this.beatT % 1, systole = smooth(0.02, 0.14, ph) * (1 - smooth(0.3, 0.42, ph)); return { ph, systole, diastole: 1 - systole };
  }
  // The guidewire runs through the lumen and out of the nosecone, then along the ventricle to its curled tip.
  updateWire(S) {
    const w = S.wire, dv = S.dev, cl = this.cl, path = this.path, sTip = this.sTipNow ?? (dv.sd ?? dv.s), P = cl.P, key = [Math.round(sTip * 20), Math.round(w.s * 4), S.wireVer, w.removed ? 1 : 0, Math.round((P[300] + 3 * P[301] + 7 * P[302] + P[900] + 3 * P[901] + 7 * P[902]) * 200), S.fx ? S.fx.type + Math.round(S.fx.t * 20) : ''].join(',');
    if (key === this.wireKey) return; this.wireKey = key; if (w.removed) { this.wirePts = []; this.wireTube.fromPoints([], () => 0.45); return; }
    const pts = [], dTip = Math.max(0, sTip - w.s), nIdx = cl.n - 1, tEnd = cl.tan(CL.total, new THREE.Vector3()), pEnd = cl.at(CL.total, new THREE.Vector3());
    for (let k = 10; k >= 1; k--) pts.push(pEnd.clone().addScaledVector(tEnd, k * 12));
    const iStart = Math.min(nIdx, Math.ceil(dTip / CL.step)); for (let i = nIdx; i >= iStart; i--) pts.push(new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); this.wireTipIdx = pts.length - 1;
    if (dTip <= 0) {
      const ctrl = [cl.at(0, new THREE.Vector3())], sEnd = Math.min(w.s, path.length - 16); for (let s = sTip + 6; s < sEnd - 3; s += 6) ctrl.push(path.pos(s, new THREE.Vector3()));
      const T = path.pos(sEnd, new THREE.Vector3()); if (sEnd > sTip + 1) ctrl.push(T.clone()); const t = path.tan(Math.min(sEnd, path.length - 1), new THREE.Vector3()), u = path.e1(sEnd, new THREE.Vector3()).addScaledVector(path.e2(sEnd, new THREE.Vector3()), 0.4); u.addScaledVector(t, -u.dot(t)).normalize();
      const Rc = 6.6, Cc = T.clone().addScaledVector(u, Rc); for (let th = 10; th <= 430; th += 10) { const a = th * D2R, k = 1 - 0.18 * th / 430; ctrl.push(Cc.clone().addScaledVector(u, -Math.cos(a) * Rc * k).addScaledVector(t, Math.sin(a) * Rc * k)); }
      const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal'); curve.arcLengthDivisions = ctrl.length * 6; const fw = curve.getSpacedPoints(Math.max(4, Math.ceil(curve.getLength() / 1.2))); for (let i = 1; i < fw.length; i++) pts.push(fw[i]);
    }
    this.wirePts = pts; this.wireTube.fromPoints(pts, () => 0.445);
  }
  // Test helper: smallest gap between the crimped part of the frame and the bore of the capsule (mm)
  capsuleMargin() { let m = 1e9; const C = new THREE.Vector3(), a = new THREE.Vector3(); for (let u = 0; u <= 48; u += 0.5) { const d = DEV.noseL + this.zAt(u); if (d < this.capEdgeNow + 0.6) continue; this.cl.at(d, C); this.vp(u, 33, a); m = Math.min(m, this.capInnerR(d - this.capEdgeNow) - C.distanceTo(a) - DEV.strutT / 2); } return m; }
}
