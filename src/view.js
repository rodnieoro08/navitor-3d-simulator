// One renderer, one canvas, two views: the X-ray view (C-arm, orthographic) and the 3D view. One is the main image, the other a small inset (or both side by side).
// A second 2D canvas on top carries the guides, the measurements and the labels.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadOverlays } from './overlays.js';
import { D2R, clamp, lerp, smooth, beamDir } from './util.js';
import { U } from './scene.js';
import { R_ANN } from './anatomy.js';
import { DEV, PARTS } from './device.js';

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy,0.0,1.0); }';
// thickness map -> small blurred copy (scatter and glare) -> one exposure value -> detector image
const LOW_FS = 'varying vec2 vUv; uniform sampler2D tAcc; uniform vec2 uPx; void main(){ float s=0.0; for(int i=0;i<4;i++) for(int j=0;j<4;j++) s+=texture2D(tAcc, vUv+uPx*(vec2(float(i),float(j))-1.5)*2.0).r; gl_FragColor=vec4(vec3(s/16.0),1.0); }';
const EXP_FS = 'uniform sampler2D tLow; uniform float uBase; void main(){ float s=0.0,w=0.0; for(int i=0;i<9;i++) for(int j=0;j<9;j++){ vec2 p=vec2(float(i),float(j))/8.0; float k=1.0-0.75*length(p-0.5); s+=k*exp(-(uBase+texture2D(tLow, mix(vec2(0.08),vec2(0.92),p)).r)); w+=k; } gl_FragColor=vec4(vec3(s/w),1.0); }';
const POST_FS = `
precision highp float; varying vec2 vUv; uniform sampler2D tAcc; uniform sampler2D tLow; uniform sampler2D tExp; uniform vec2 uPx; uniform vec2 uLow; uniform float uBase; uniform float uT; uniform float uAspect; uniform float uNoise; uniform float uCorner; uniform vec4 uBox; uniform vec2 uCut;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float A(vec2 u){ return texture2D(tAcc,u).r; }
float L(vec2 u){ return (texture2D(tLow,u+uLow*vec2(0.5,0.5)).r+texture2D(tLow,u+uLow*vec2(-0.5,0.5)).r+texture2D(tLow,u+uLow*vec2(0.5,-0.5)).r+texture2D(tLow,u-uLow*vec2(0.5,0.5)).r)*0.25; }
float gn(vec2 p,float s){ return h(p+s*17.31)+h(p*1.7+s*5.17+3.1)-1.0; }
void main(){
  if(uCut.x!=0.0){ vec2 q=abs(gl_FragCoord.xy-uBox.xy)-uBox.zw+uCut.y; if((length(max(q,0.0))+min(max(q.x,q.y),0.0)-uCut.y)*uCut.x<0.0) discard; }  // round corners for the small picture: +1 leaves a hole for it, -1 cuts itself out
  vec2 u=vUv; float a=A(u)*0.36+(A(u+vec2(uPx.x,0.))+A(u-vec2(uPx.x,0.))+A(u+vec2(0.,uPx.y))+A(u-vec2(0.,uPx.y)))*0.12+(A(u+uPx)+A(u-uPx)+A(u+vec2(uPx.x,-uPx.y))+A(u+vec2(-uPx.x,uPx.y)))*0.04;
  float low=L(u), T=exp(-(uBase+a)), Tl=exp(-(uBase+low)), I=T*0.9+Tl*0.1, g=texture2D(tExp,vec2(0.5)).r;
  float x=I/max(g,1e-3); x+=0.30*(I-Tl)/max(g,1e-3);                              // edge enhancement of the image chain
  vec2 px=u/uPx; float f=floor(uT*24.0); float n=gn(floor(px),f)*0.62+gn(floor(px*0.5),f+7.0)*0.38;
  x+=n*uNoise*0.085*sqrt(max(x,0.05));
  x=max(x,0.0); float v=x/(x+0.62); v=pow(clamp(v*1.02,0.0,1.0),1.22)*1.02;       // film-like response: soft highlights, deep metal
  vec2 c=abs(u-0.5)*vec2(uAspect,1.0), b=vec2(uAspect,1.0)*0.5-uCorner; float d=length(max(c-b+0.002,0.0))-uCorner; float m=1.0-smoothstep(-0.012,0.0,d);
  v*=mix(0.86,1.0,1.0-smoothstep(0.25,0.95,length((u-0.5)*vec2(uAspect,1.0))));
  gl_FragColor=vec4(vec3(0.985,1.0,1.01)*v*m,1.0);
}`;
// median of 3 x 3 pixels: bone and soft tissue are smooth, so a single odd pixel can only be a rounding error of the graphics chip
const MED_FS = `varying vec2 vUv; uniform sampler2D tV; uniform vec2 uPx; float s(float i,float j){ return clamp(texture2D(tV,vUv+uPx*vec2(i,j)).r,-8.0,8.0); }
void o(inout float a, inout float b){ float t=min(a,b); b=max(a,b); a=t; }
void main(){ float a=s(-1.,-1.),b=s(0.,-1.),c=s(1.,-1.),d=s(-1.,0.),e=s(0.,0.),f=s(1.,0.),g=s(-1.,1.),h=s(0.,1.),i=s(1.,1.);
 o(b,c);o(e,f);o(h,i);o(a,b);o(d,e);o(g,h);o(b,c);o(e,f);o(h,i);o(a,d);o(f,i);o(e,h);o(b,e);o(d,g);o(c,f);o(e,h);o(e,c);o(g,e);o(e,c); gl_FragColor=vec4(vec3(e),1.0); }`;
const BG_FS = 'varying vec2 vUv; void main(){ float d=length((vUv-vec2(0.5,0.58))*vec2(1.15,1.0)); vec3 c=mix(vec3(0.118,0.150,0.196),vec3(0.028,0.039,0.058),smoothstep(0.0,0.85,d)); gl_FragColor=vec4(c,1.0); }';

export class Views {
  constructor(sim, world, device, dom) {
    this.sim = sim; this.W = world; this.dev = device; this.dom = dom; this.F = world.F; this.P = world.P;
    this.main = 'flu'; this.layout = 'pip'; this.overlay = loadOverlays(); this.zoom = 1; this.free = false; this.quality = Math.min(window.devicePixelRatio || 1, 2); this.guided = true; this.showInset = true;
    const r = this.r = new THREE.WebGLRenderer({ canvas: dom.gl, antialias: true, powerPreference: 'high-performance' }); this.floatOK = !!(r.extensions.has('EXT_color_buffer_float') || r.extensions.has('EXT_color_buffer_half_float'));
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 0.96; r.autoClear = false; r.setClearColor(0x000000, 1);
    try { const pm = new THREE.PMREMGenerator(r); this.env = pm.fromScene(new RoomEnvironment(), 0.035).texture; pm.dispose(); } catch (e) { this.env = null; }
    world.scene.environmentIntensity = 0.7;
    this.camF = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 1600); this.cam3 = new THREE.PerspectiveCamera(30, 1, 5, 3000);
    const half = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    this.rtV = new THREE.WebGLRenderTarget(64, 64, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); this.rt = new THREE.WebGLRenderTarget(64, 64, { ...half, samples: 4 }); this.rtLow = new THREE.WebGLRenderTarget(16, 16, half); this.rtExp = new THREE.WebGLRenderTarget(1, 1, half);
    const quad = (fs, uniforms) => { const s = new THREE.Scene(), m = new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false }); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return { s, m, u: uniforms }; };
    this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); const base = 1.25;
    this.pLow = quad(LOW_FS, { tAcc: { value: this.rt.texture }, uPx: { value: new THREE.Vector2() } }); this.pExp = quad(EXP_FS, { tLow: { value: this.rtLow.texture }, uBase: { value: base } });
    this.pOut = quad(POST_FS, { tAcc: { value: this.rt.texture }, tLow: { value: this.rtLow.texture }, tExp: { value: this.rtExp.texture }, uPx: { value: new THREE.Vector2() }, uLow: { value: new THREE.Vector2() }, uBase: { value: base }, uT: { value: 0 }, uAspect: { value: 1 }, uNoise: { value: 1 }, uCorner: { value: 0.045 }, uBox: { value: new THREE.Vector4() }, uCut: { value: new THREE.Vector2() } });
    this.pBg = quad(BG_FS, {}); this.pCopy = quad(MED_FS, { tV: { value: this.rtV.texture }, uPx: { value: new THREE.Vector2() } });
    this.center = new THREE.Vector3(); this.centerT = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.upT = new THREE.Vector3(0, 1, 0); this.fov = 90; this.fovT = 90; this.orbit = new THREE.Vector3(0, 0, 1);
    this.ctx = dom.ov.getContext('2d'); this.rects = { flu: { x: 0, y: 0, w: 10, h: 10 }, td: { x: 0, y: 0, w: 10, h: 10 } }; this.labelRects = []; this.safe = { top: 54, bottom: 12 };
    this.raycaster = new THREE.Raycaster(); this.bindOrbit(); this.size(); this.updateTarget(true);
  }
  // ---------------------------------------------------------------- layout
  size() {
    const el = this.dom.stage, W = Math.max(40, el.clientWidth), H = Math.max(40, el.clientHeight), q = this.quality;
    if (this._W !== W || this._H !== H || this._q !== q) { this._W = W; this._H = H; this._q = q; this.r.setPixelRatio(q); this.r.setSize(W, H, false); const ov = this.dom.ov, pr = Math.min(window.devicePixelRatio || 1, 2); ov.width = Math.round(W * pr); ov.height = Math.round(H * pr); this.pr = pr; this._lay = ''; }
    const small = Math.min(W, H) < 480, iw = Math.round(small ? clamp(W * 0.32, 104, 150) : clamp(W * 0.27, 170, 300)), ih = Math.round(iw * (small ? 0.86 : 0.8)), m = small ? 8 : 14;
    // At the root the annulus, its measurements and the coronaries are low in the picture, on the way there the vessel ahead is high. So on small and upright screens, and wherever it would
    // hide the depth on the left cusp side, the small picture sits at the top once the valve is at the root
    const hides = W / 2 + H * 0.15 + 93 > W - iw - m && H * 0.7 + 14 > H - ih - m, high = !!this.rootMode && (small || hides || innerHeight > innerWidth);
    const key = [W, H, this.layout, this.main, this.showInset, high].join(); if (key === this._lay) return; this._lay = key; this.small = small;
    const other = this.main === 'flu' ? 'td' : 'flu', R = this.rects, full = { x: 0, y: 0, w: W, h: H };
    if (this.layout === 'split' && W > 700) { const a = Math.floor(W / 2) - 2; R.flu = { x: 0, y: 0, w: a, h: H }; R.td = { x: a + 4, y: 0, w: W - a - 4, h: H }; this.inset = null; }
    else { R[this.main] = full; R[other] = { x: W - iw - m, y: high ? m : H - ih - m, w: iw, h: ih }; this.inset = this.showInset ? R[other] : null; }
    if (this.onLayout) this.onLayout();
  }
  setMain(m) { this.main = m; this.layout = 'pip'; this.size(); }
  setLayout(l) { this.layout = l; this.size(); }
  swap() { this.setMain(this.main === 'flu' ? 'td' : 'flu'); }
  // ---------------------------------------------------------------- free look in the 3D view: drag to turn, pinch or wheel to zoom
  bindOrbit() {
    const el = this.dom.grab, pts = new Map(); let pinch = 0, moved = 0;
    const in3 = (e) => { const b = this.dom.stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, r = this.rects.td; return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h && !(this.inset === r); };
    el.addEventListener('pointerdown', e => { if (this.off) return; pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; try { el.setPointerCapture(e.pointerId); } catch { } this._drag3 = in3(e); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    el.addEventListener('pointermove', e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch > 10) this.zoom = clamp(this.zoom * d / pinch, 0.5, 5); pinch = d; return; }
      if (this._drag3 && moved > 4) this.turn(dx, dy); });
    const up = e => { if (pts.delete(e.pointerId) && moved < 6 && e.type === 'pointerup') this.pick(e); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', e => { if (this.off) return; e.preventDefault(); this.zoom = clamp(this.zoom * Math.exp(-e.deltaY * 0.0012), 0.5, 5); }, { passive: false });
  }
  turn(dx, dy) { if (!this.free) { this.free = true; if (this.onFree) this.onFree(true); } const k = 0.0075, o = this.orbit, up = this.up; o.applyAxisAngle(up, -dx * k); const right = new THREE.Vector3().crossVectors(up, o).normalize(), a = clamp(-dy * k, -0.4, 0.4), t = o.clone().applyAxisAngle(right, a); if (Math.abs(t.dot(up)) < 0.985) o.copy(t); o.normalize(); }
  follow() { this.free = false; if (this.onFree) this.onFree(false); }
  pick(e) { const b = this.dom.stage.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, r = this.rects.td; if (this.inset === r || x < r.x || x > r.x + r.w) return; this.raycaster.setFromCamera({ x: (x - r.x) / r.w * 2 - 1, y: -((y - r.y) / r.h) * 2 + 1 }, this.cam3); this.W.reg.setMode('anat'); const objs = []; for (const id in this.dev.parts) for (const o of this.dev.parts[id]) if (o.visible) objs.push(o); for (const o of objs) if (o.geometry && !o.isInstancedMesh) { o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000); } const hit = this.raycaster.intersectObjects(objs, false)[0]; if (this.onPick) this.onPick(hit ? hit.object.userData.part : null, x, y); }
  // ---------------------------------------------------------------- where the table is
  updateTarget(snap = false) {
    const S = this.sim, lm = S.lm, path = S.path, F = this.F, d = S.dev, ph = S.phase, nearRoot = d.s > lm.ann - 85; let c, fov, root;
    if (ph >= 4 && ph <= 7 || (ph === 8 && nearRoot) || (ph === 9 && !S.flags.wireRemoved) || S.finished) { const tabs = ph === 8 && !S.chk.tabs && !S.flags.tabsUnchecked; c = F.n.clone().multiplyScalar(tabs ? (this.small ? 43 : 34) : ph >= 5 ? 13 : 7); fov = tabs ? (this.small ? 31 : 27) : ph >= 5 && ph <= 7 ? 38 : 42; root = true; }
    else if (ph === 9) { c = path.pos(lm.plaque); fov = 80; root = false; }
    else { c = path.pos(clamp(d.s - 14, 0, path.length)); fov = d.s < lm.bif + 60 ? 66 : d.s < lm.descTop ? 84 : 86; root = false; if (ph === 1 && d.s < lm.cfa + 50) fov = 62; if (ph === 2) { const n = smooth(60, 14, Math.abs(d.s - lm.check)); fov = lerp(60, 30, n); c = path.pos(clamp(d.s - lerp(24, 25, n), 0, path.length)); } if (ph === 3) { const k = smooth(lm.check, lm.archStart + 60, d.s); c.lerp(new THREE.Vector3(-14, 86, -24), 0.8 * k); fov = lerp(74, 94, k); } }
    this.centerT.copy(c); this.fovT = fov / this.zoom; this.upT.copy(root ? F.n : _Y); this.rootMode = root; if (snap) { this.center.copy(c); this.fov = this.fovT; this.up.copy(this.upT); }
  }
  frameUpdate(dt) {
    this.size(); this.updateTarget(); const k = clamp(dt * 3.5, 0, 1); this.center.lerp(this.centerT, k); this.fov = lerp(this.fov, this.fovT, clamp(dt * 6, 0, 1)); this.up.lerp(this.upT, clamp(dt * 4, 0, 1)).normalize();
    const S = this.sim, b = beamDir(S.carm.lao, S.carm.cra), f = this.rects.flu, t = this.rects.td, cm = this.camF, asp = f.w / f.h, fv = asp < 1 ? this.fov / Math.max(asp, 0.72) : this.fov;
    this.fovF = fv; cm.left = -fv * asp; cm.right = fv * asp; cm.top = fv; cm.bottom = -fv; cm.updateProjectionMatrix(); cm.up.copy(this.up); if (Math.abs(this.up.dot(b)) > 0.98) cm.up.set(0, 0, 1); cm.position.copy(this.center).addScaledVector(b, 700); cm.lookAt(this.center); cm.updateMatrixWorld(true);
    U.beat.value.copy(this.F.n).multiplyScalar(S.rootDelta || 0); this.W.rootGroup.position.copy(U.beat.value); this.contrast();
    { const inRoot = S.phase >= 5, e = inRoot && this.dev.eAt ? Math.max(0, (this.dev.eAt(6) + this.dev.eAt(14)) / 2) : (S.phase === 4 && S.sysZ() > -26 ? 0.28 : 0); this.W.setCusps(clamp(e, 0, 1)); }
    const c3 = this.cam3, a3 = t.w / t.h; c3.aspect = a3; c3.updateProjectionMatrix(); const f3 = (a3 < 1 ? this.fov / Math.max(a3, 0.72) : this.fov) * 1.04, dist = f3 / Math.tan(c3.fov * D2R / 2);
    if (!this.free) this.orbit.copy(b); c3.up.copy(this.up); if (Math.abs(this.up.dot(this.orbit)) > 0.99) c3.up.set(0, 0, 1); c3.position.copy(this.center).addScaledVector(this.orbit, dist); c3.lookAt(this.center); c3.updateMatrixWorld(true);
    const L = this.W.lights; if (L) { const right = new THREE.Vector3().crossVectors(c3.up, this.orbit).normalize(); L.key.position.copy(this.center).addScaledVector(this.orbit, 420).addScaledVector(c3.up, 330).addScaledVector(right, 240); L.fill.position.copy(this.center).addScaledVector(this.orbit, 300).addScaledVector(right, -380).addScaledVector(c3.up, -60); L.rim.position.copy(this.center).addScaledVector(this.orbit, -380).addScaledVector(c3.up, 260); for (const n of ['key', 'fill', 'rim']) { L[n].target.position.copy(this.center); L[n].target.updateMatrixWorld(); } }
  }
  contrast() { // where the bolus is, how dense it still is
    const C = this.sim.contrast, set = this.W.setPool, bolus = (q, speed = 1) => { const x = q.t / q.dur; return { f: clamp(q.t * speed, 0, 1.5), a: smooth(0, 0.06, x) * (1 - smooth(0.5, 1, x)) }; };
    const r = C.root, r0 = r && bolus(r, 1.5); set('root', r ? r0.f + 0.1 : -1, r ? 0.034 * r0.a : 0, r ? 0.5 * r0.a : 0); set('asc', r ? (r.t - 0.3) * 0.75 : -1, r ? 0.034 * r0.a : 0, r ? 0.5 * r0.a : 0, 0.55);
    const c = C.cor, c0 = c && bolus(c); for (const n of ['rca', 'lad', 'lcx']) set(n, c ? (c.t - (n === 'rca' ? 0.35 : n === 'lad' ? 0.4 : 0.55)) * (0.35 + 0.55 * c.amt) : -1, c ? 0.21 * c0.a * (0.35 + 0.65 * c.amt) : 0, c ? 0.75 * c0.a * c.amt : 0);
    const l = C.lv, l0 = l && bolus(l); set('lv', l ? (l.t - 0.5) * 0.7 : -1, l ? 0.017 * l0.a * l.amt : 0, l ? 0.35 * l0.a * l.amt : 0); const j = C.pvlJet, j0 = j && bolus(j, 1.4); set('jet', j ? j0.f : -1, j ? 0.10 * j0.a * j.amt : 0, j ? 0.9 * j0.a * j.amt : 0);
    const i = C.iliac, i0 = i && bolus(i); set('iliac', i ? i.t * 0.8 : -1, i ? 0.085 * i0.a : 0, i ? 0.5 * i0.a : 0); set('iliacL', i ? i.t * 0.8 - 0.22 : -1, i ? 0.05 * i0.a : 0, i ? 0.35 * i0.a : 0);
  }
  // ---------------------------------------------------------------- drawing
  vp(rect) { const H = this._H; this.r.setScissorTest(true); this.r.setViewport(rect.x, H - rect.y - rect.h, rect.w, rect.h); this.r.setScissor(rect.x, H - rect.y - rect.h, rect.w, rect.h); }
  drawFluoro(rect, t, inset) {
    const r = this.r, q = this.quality * (inset ? 1 : 0.92), w = Math.max(8, Math.round(rect.w * q)), h = Math.max(8, Math.round(rect.h * q)), lw = Math.max(4, w >> 3), lh = Math.max(4, h >> 3);
    if (this.rt.width !== w || this.rt.height !== h) { this.rt.setSize(w, h); this.rtV.setSize(w, h); this.rtLow.setSize(lw, lh); } this.W.scene.environment = null; this.W.scene.background = null;
    r.setScissorTest(false); r.setClearColor(0x000000, 1); r.setRenderTarget(this.rtV); r.clear(); this.W.reg.setMode('vol'); r.render(this.W.scene, this.camF);        // thickness of everything soft or bony
    this.pCopy.u.uPx.value.set(1 / w, 1 / h); r.setRenderTarget(this.rt); r.clear(); r.render(this.pCopy.s, this.qcam); this.W.reg.setMode('thin'); r.render(this.W.scene, this.camF);                          // plus wires, frame, markers and calcium, antialiased
    this.pLow.u.uPx.value.set(1 / w, 1 / h); r.setRenderTarget(this.rtLow); r.render(this.pLow.s, this.qcam); r.setRenderTarget(this.rtExp); r.render(this.pExp.s, this.qcam); r.setRenderTarget(null);
    const u = this.pOut.u; u.uPx.value.set(1 / w, 1 / h); u.uLow.value.set(1 / lw, 1 / lh); u.uT.value = t; u.uAspect.value = rect.w / rect.h; u.uNoise.value = inset ? 0.6 : 1; u.uCorner.value = inset ? 0.06 : 0.03;
    const i = this.layout !== 'split' && this.inset, k = this.quality; u.uCut.value.set(i ? (inset ? -1 : 1) : 0, 12 * k); if (i) u.uBox.value.set((i.x + i.w / 2) * k, (this._H - i.y - i.h / 2) * k, i.w / 2 * k - (inset ? 0 : 0.75), i.h / 2 * k - (inset ? 0 : 0.75)); this.vp(rect); r.render(this.pOut.s, this.qcam);
  }
  draw3D(rect) { const r = this.r; this.W.reg.setMode('anat'); this.W.scene.environment = this.env; this.vp(rect); r.clearDepth(); r.render(this.pBg.s, this.qcam); r.clearDepth(); r.render(this.W.scene, this.cam3); }
  render(dt, t) {
    this.frameUpdate(dt); const r = this.r; r.setRenderTarget(null); r.setScissorTest(false); if (this.layout === 'split') { r.setClearColor(0x05080e, 1); r.clear(); } 
    for (const v of ['td', 'flu']) { // 3D first: the X-ray film is then laid round the small picture, or is the small picture
      const ins = this.layout !== 'split' && v !== this.main; if (ins && !this.showInset) continue; const rc = this.rects[v]; if (v === 'flu') this.drawFluoro(rc, t, ins); else this.draw3D(rc);
    } r.setScissorTest(false);
    this.drawOverlay(t);
  }
  proj(p, view = 'flu', out = new THREE.Vector3()) { const R = this.rects[view]; out.copy(p).project(view === 'flu' ? this.camF : this.cam3); return out.set(R.x + (out.x * 0.5 + 0.5) * R.w, R.y + (-out.y * 0.5 + 0.5) * R.h, out.z); }
  drawOverlay(t) {
    const S = this.sim, x = this.ctx, O = this.overlay, pr = this.pr, F = this.F, d = S.dev, vi = S.viewInfo(), rd = U.beat.value; x.setTransform(pr, 0, 0, pr, 0, 0); x.clearRect(0, 0, this._W, this._H); this.labelRects = [];
    const mainF = this.layout === 'split' || this.main === 'flu', main3 = this.layout === 'split' || this.main === 'td';
    const clip = (R, fn) => { x.save(); x.beginPath(); x.rect(R.x, R.y, R.w, R.h); x.clip(); fn(); x.restore(); }; const line = (a, b) => { x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); };
    const root = this.rootMode && S.phase >= 4;
    if (mainF) clip(this.rects.flu, () => {
      if (this.inset) { x.beginPath(); x.rect(0, 0, this._W, this._H); const i = this.inset; x.rect(i.x - 4, i.y - 4, i.w + 8, i.h + 8); x.clip('evenodd'); }
      if (root && O.measures) this.drawDepth(x, vi, rd); if (root && O.guides && S.phase <= 8) this.drawAnnulus(x, vi, rd, line); if (S.phase === 2 && O.guides) this.drawLevel(x, line, 'flu');
      this.reserved = this.labelRects.length; if (O.labels) this.callouts(x, 'flu', this.labelsF(vi, rd)); this.reserved = 0; if (this._W >= 520 || root) this.drawScale(x);
    });
    if (main3) clip(this.rects.td, () => { if (S.phase === 2 && O.guides) this.drawLevel(x, line, 'td'); this.reserved = this.labelRects.length; if (O.labels) this.callouts(x, 'td', this.labels3(rd)); this.reserved = 0; });
    if (S.fx) { const p = this.proj(S.path.pos(clamp(S.fx.s, 0, S.path.length)), mainF ? 'flu' : 'td'), k = 0.5 + 0.5 * Math.sin(t * 8); x.strokeStyle = `rgba(255,${130 + 70 * k | 0},70,0.95)`; x.lineWidth = 3; x.beginPath(); x.arc(p.x, p.y, 26 + 9 * k, 0, 7); x.stroke(); }
  }
  // annulus ring, cusp nadirs and the 3 mm target line
  drawAnnulus(x, vi, rd, line) {
    const F = this.F, S = this.sim, ring = []; for (let i = 0; i <= 72; i++) ring.push(this.proj(F.pt(i * 5, R_ANN, 0).add(rd))); x.setLineDash([]); x.strokeStyle = vi.edgeOn ? 'rgba(255,225,77,0.95)' : 'rgba(255,225,77,0.6)'; x.lineWidth = 1.5; x.beginPath(); ring.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.stroke();
    const col = { NCC: '#ffb84d', RCC: '#5bd67c', LCC: '#c19bff' }; for (const k in col) { const p = this.proj(F.pt(F.cuspAz[k], R_ANN, 0).add(rd)); x.fillStyle = col[k]; x.beginPath(); x.arc(p.x, p.y, 4, 0, 7); x.fill(); }
    if (S.phase >= 5 && S.phase <= 7 && vi.edgeLoose) { const a = this.proj(F.pt(180, 20, -3).add(rd)), b = this.proj(F.pt(0, 20, -3).add(rd)), c = this.proj(F.pt(60, 20, -3).add(rd)), e = this.proj(F.pt(240, 20, -3).add(rd)); const far = Math.abs(a.x - b.x) > Math.abs(c.x - e.x) ? [a, b] : [c, e]; x.strokeStyle = 'rgba(92,226,150,0.9)'; x.setLineDash([6, 5]); x.lineWidth = 1.4; line(far[0], far[1]); x.setLineDash([]); if (this.overlay.labels && this._W > 520) { const l = far[0].x < far[1].x ? far[0] : far[1]; let y = l.y; for (const b of this.labelRects) if (b.y < y + 12 && b.y + b.h > y - 12 && b.x < l.x) y = b.y + b.h + 12; this.tag(x, '3 mm target', l.x - 4, y, '#8ff0b6', 'right'); } }
  }
  // the level of the annulus in the descending aorta. While it is still outside the picture an arrow says which way it is and how far
  drawLevel(x, line, view) {
    const S = this.sim, p = this.proj(S.path.pos(S.lm.level), view), R = this.rects[view], up = p.y < R.y + 6; x.setLineDash([]);
    if (up || p.y > R.y + R.h - 6) {
      const d = Math.abs(S.lm.check - S.dev.s), s = `yellow line: ${d > 25 ? Math.round(d / 10) * 10 : Math.round(d)} mm ${up ? 'up' : 'down'}`; x.font = '600 ' + FONT(12); const w = x.measureText(s).width + 12, cx = R.x + Math.max(R.w / 2, 126 + w / 2), y = up ? R.y + (this._W < 520 ? 34 : 92) : R.y + R.h - 34, a = up ? -1 : 1; this.tag(x, s, cx - w / 2, y, '#ffe98a');
      x.fillStyle = '#ffe14d'; x.beginPath(); x.moveTo(cx, y + a * 25); x.lineTo(cx - 9, y + a * 14); x.lineTo(cx + 9, y + a * 14); x.fill(); return;
    }
    x.strokeStyle = 'rgba(255,225,77,0.85)'; x.setLineDash([7, 6]); x.lineWidth = 1.4; line({ x: R.x + 12, y: p.y }, { x: R.x + R.w - 12, y: p.y }); x.setLineDash([]); if (p.y > R.y + 60 && p.y < R.y + R.h - 20) this.tag(x, 'level of the annulus', R.x + 14, p.y - 12, '#ffe98a', 'left');
  }
  // calipers on the image: how deep the inflow edge sits below the annulus on the side this view shows
  drawDepth(x, vi, rd) {
    const S = this.sim, d = S.dev, F = this.F; if (S.phase < 5 || S.phase > 8 || d.f < 0.06 || !vi.edgeLoose || (S.phase === 8 && !d.released)) return; const sides = vi.threeCusp ? [['LCC', d.h - d.tilt]] : vi.cuspOverlap ? [['NCC', d.h]] : []; if (S.phase === 8 && !this.rootMode) return;
    for (const [k, h] of sides) { const lo = k === 'NCC' ? 3 : 2.5;
      const az = F.cuspAz[k], a = this.proj(F.pt(az, R_ANN, 0).add(rd)), b = this.proj(F.pt(az, R_ANN, -h).add(rd)), c = this.proj(F.n.clone().multiplyScalar(-h / 2).add(rd)), dirx = a.x < c.x ? -1 : 1, off = 15 * dirx, col = d.f < 0.62 ? '#f0f4fa' : h >= lo - 0.05 && h <= 4.55 ? '#6ff0a4' : h >= lo - 0.8 && h <= 5.2 ? '#ffd35c' : '#ff8d7d';
      x.strokeStyle = col; x.lineWidth = 2; const xx = a.x + off; x.beginPath(); x.moveTo(xx - 6, a.y); x.lineTo(xx + 6, a.y); x.moveTo(xx - 6, b.y); x.lineTo(xx + 6, b.y); x.moveTo(xx, a.y); x.lineTo(xx, b.y); x.stroke(); this.tag(x, `${h.toFixed(1)} mm`, xx + 10 * dirx, (a.y + b.y) / 2, col, dirx < 0 ? 'right' : 'left', 15, true);
    }
  }
  drawScale(x) { const R = this.rects.flu, mm = R.h / (2 * this.fovF), L = this.fovF > 55 ? 50 : 10, w = L * mm, X = R.x + 14, Y = R.y + R.h - 14; x.strokeStyle = 'rgba(214,226,243,0.75)'; x.lineWidth = 2; x.beginPath(); x.moveTo(X, Y - 4); x.lineTo(X, Y); x.lineTo(X + w, Y); x.lineTo(X + w, Y - 4); x.stroke(); x.font = FONT(11); x.fillStyle = 'rgba(214,226,243,0.85)'; x.textBaseline = 'bottom'; x.textAlign = 'left'; x.fillText(`${L} mm`, X + w + 7, Y + 3); }
  tag(x, s, px, py, col, align = 'left', size = 12, bold = false) { x.font = (bold ? '700 ' : '600 ') + FONT(size); x.textBaseline = 'middle'; const w = x.measureText(s).width, h = size + 8, X = align === 'right' ? px - w - 12 : px; x.fillStyle = 'rgba(6,10,16,0.72)'; round(x, X, py - h / 2, w + 12, h, 6); x.fill(); x.fillStyle = col; x.textAlign = 'left'; x.fillText(s, X + 6, py + 0.5); this.labelRects.push({ x: X, y: py - h / 2, w: w + 12, h, s }); }
  labelsF(vi, rd) {
    const S = this.sim, F = this.F, d = S.dev, L = [], p = (q) => q.clone().add(rd), P = this.P; const small = this._W < 520;
    if (S.phase <= 3) { L.push(['Nosecone', this.dev.tipPos, 2]); if (S.phase === 1) L.push(['Calcified bend', S.path.pos(S.lm.plaque), 3]); if (S.phase === 2) L.push(['Vision markers', mid(this.dev.vision), 3]); if (S.phase >= 2 && !small) L.push(['Pigtail', P.pigtail.pos(P.pigtail.nearest(this.center)), 0]); if (S.wire.s > d.s + 10 && S.phase === 1 && !small) L.push(['Stiff wire', S.path.pos(d.s + 34), 0]); }
    else if (this.rootMode) { if (S.phase === 4) { L.push(['Inner shaft marker', pos(this.dev.innerMarker), 3]); if (!small) L.push(['Nosecone', this.dev.tipPos, 0]); } if (S.phase >= 5 && S.phase <= 8) if (!small || S.phase === 8) L.push(['Vision markers', mid(this.dev.vision), 1]); if (!small || S.phase === 4) L.push(['Pigtail in the NCC', p(P.pigtailTip), 1]); if (S.phase === 8 && !S.chk.tabs && d.released) DEV.tabAz.forEach((a, i) => { L.push([`Tab ${i + 1}`, this.dev.vp(49.6, this.dev.rollNow + a, new THREE.Vector3()), 5]); });
      if (vi.edgeLoose) { L.push(['NCC', p(F.pt(180, R_ANN, 0)), 2]); if (!vi.cuspOverlap) { L.push(['LCC', p(F.pt(60, R_ANN, 0)), 2]); L.push(['RCC', p(F.pt(-60, R_ANN, 0)), 2]); } else L.push(['RCC + LCC', p(F.pt(0, R_ANN, 0)), 2]); } if (S.contrast.cor) { L.push(['RCA', p(P.coronaries.rca.pos(14)), 2]); L.push(['LCA', p(P.coronaries.lad.pos(12)), 2]); } if (!small && S.phase <= 5) L.push(['Pacing lead', P.lead.pos(P.lead.length - 26), 0]); }
    else if (S.phase === 8) L.push(['Nosecone', this.dev.tipPos, 3], ['Capsule', this.dev.cl.at(this.dev.capEdgeNow + 2), 3]); // on the way out: the two that have to meet
    return L;
  }
  labels3(rd) {
    const S = this.sim, F = this.F, d = S.dev, P = this.P, L = [], p = (q) => q.clone().add(rd), dv = this.dev, small = this._W < 520;
    if (S.phase <= 3) { L.push(['Nosecone', dv.tipPos, 2], ['Valve capsule', dv.cl.at(DEV.noseL + 38), 3]); if (S.phase === 1) L.push(['Calcified bend', S.path.pos(S.lm.plaque), 2]); if (S.phase === 3) L.push(['Left subclavian', new THREE.Vector3(20, 190, -34), 0], ['Brachiocephalic', new THREE.Vector3(-64, 196, 2), 0]); if (S.phase === 2) L.push(['Vision markers', mid(dv.vision), 4]); if (!small) L.push(['Stiff wire', S.path.pos(Math.min(d.s + 40, S.lm.ann + 40)), 0]); return L; }
    if (!this.rootMode) { L.push(['Nosecone', dv.tipPos, 2]); if (S.phase === 8) L.push(['Valve capsule', dv.cl.at(dv.capEdgeNow + 20), 2]); return L; }
    if (S.phase === 8 && !S.chk.tabs) { DEV.tabAz.forEach((a, i) => { const q = dv.vp(49.6, dv.rollNow + a, new THREE.Vector3()); L.push([`Tab ${i + 1}`, q, 5]); }); L.push(['Retainer', dv.cl.at(dv.capEdgeNow - 1), 4]); }
    L.push(['Annulus', p(F.dir(-20).multiplyScalar(R_ANN + 0.3)), 3], ['Right coronary', p(P.coronaries.rca.pos(12)), 2], ['Left coronary', p(P.coronaries.lad.pos(10)), 2], ['Membranous septum', p(P.septum), small ? 0 : 1], ['Conduction bundle', p(P.his), 1], ['Pigtail', p(P.pigtailTip), 0]);
    if (d.f > 0.25 || d.released) L.push(['NaviSeal cuff', dv.vp(5, dv.rollNow + 60, new THREE.Vector3()), 2], ['Commissure post', dv.vp(25.6, dv.rollNow, new THREE.Vector3()), 1], ['Vision marker', pos(dv.vision[0]), 1]); else L.push(['Nosecone', dv.tipPos, 1], ['Valve capsule', dv.cl.at(DEV.noseL + 34), 2]); return L;
  }
  // labels in the margins with a thin line to the part, spaced so they never overlap
  callouts(x, view, list) {
    const R = this.rects[view], cx = R.x + R.w / 2, top0 = R.y + (R.y < 10 ? this.safe.top + (this.small && this.free ? 32 : 0) : 8), ins = this.layout === 'split' ? null : this.inset, high = ins && ins.y < R.h / 2, size = this._W < 520 ? 11 : 12.5, h = size + 8, col = { left: [], right: [] };
    for (const [s, p3, pri] of list) { if (!p3) continue; const q = this.proj(p3, view, new THREE.Vector3()); if (q.x < R.x + 4 || q.x > R.x + R.w - 4 || q.y < R.y + 6 || q.y > R.y + R.h - 6 || q.z > 1) continue; if (ins && q.x > ins.x - 3 && q.y > ins.y - 3 && q.y < ins.y + ins.h + 3) continue; col[q.x < cx ? 'left' : 'right'].push({ s, q, pri }); }
    x.font = '600 ' + FONT(size);
    for (const side of ['left', 'right']) {
      const top = side === 'right' && high ? ins.y + ins.h + 8 : top0, bottom = side === 'right' && ins ? (high ? R.y + R.h - 12 : ins.y - 10) : R.y + R.h - 92, room = Math.max(1, Math.floor((bottom - top) / (h + 5))); let A = col[side].sort((a, b) => b.pri - a.pri).slice(0, Math.min(room, this._W < 520 ? 3 : 7)).sort((a, b) => a.q.y - b.q.y); let y = top + h / 2;
      for (const l of A) { l.y = Math.max(y, Math.min(l.q.y, bottom - h / 2)); y = l.y + h + 5; } let lim = bottom - h / 2; for (let i = A.length - 1; i >= 0; i--) { if (A[i].y > lim) A[i].y = lim; lim = A[i].y - h - 5; }
      const busy = this.labelRects.slice(0, this.reserved || 0); for (let i = A.length - 1; i >= 0; i--) { const l = A[i], w = x.measureText(l.s).width + 14, X = side === 'left' ? R.x + 10 : R.x + R.w - 10 - w; if (i < A.length - 1) l.y = Math.min(l.y, A[i + 1].y - h - 4); for (let k = 0; k < 3; k++) for (const b of busy) if (X < b.x + b.w + 3 && X + w > b.x - 3 && l.y - h / 2 < b.y + b.h + 2 && l.y + h / 2 > b.y - 2) l.y = b.y - h / 2 - 4; }
      for (const l of A) { const w = x.measureText(l.s).width + 14, X = side === 'left' ? R.x + 10 : R.x + R.w - 10 - w, ax = side === 'left' ? X + w : X; x.strokeStyle = 'rgba(214,226,243,0.5)'; x.lineWidth = 1; x.beginPath(); x.moveTo(ax, l.y); const kx = lerp(ax, l.q.x, 0.35); x.lineTo(kx, l.y); x.lineTo(l.q.x, l.q.y); x.stroke(); x.fillStyle = '#eaf2ff'; x.beginPath(); x.arc(l.q.x, l.q.y, 2.4, 0, 7); x.fill();
        x.fillStyle = 'rgba(8,13,21,0.78)'; round(x, X, l.y - h / 2, w, h, 6); x.fill(); x.fillStyle = '#e9f1fd'; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(l.s, X + 7, l.y + 0.5); this.labelRects.push({ x: X, y: l.y - h / 2, w, h, s: l.s }); }
    }
  }
}
const _Y = new THREE.Vector3(0, 1, 0), FONT = (s) => `${s}px Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
const pos = (m) => new THREE.Vector3().setFromMatrixPosition(m.matrix), mid = (a) => a.reduce((s, m) => s.add(pos(m)), new THREE.Vector3()).multiplyScalar(1 / a.length);
function round(x, X, Y, w, h, r) { x.beginPath(); if (x.roundRect) x.roundRect(X, Y, w, h, r); else x.rect(X, Y, w, h); }
export { PARTS };
