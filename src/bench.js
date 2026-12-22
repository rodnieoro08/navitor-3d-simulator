// The valve on its own: a studio view with a capsule slider. Also the picture behind the title. Uses the same Device class as the case, on a straight wire.
import * as THREE from 'three';
import { Path } from './anatomy.js';
import { Registry } from './scene.js';
import { Device, DEV, PARTS } from './device.js';
import * as PH from './physics.js';
import { clamp, lerp, smooth } from './util.js';

export class Bench {
  constructor(views) {
    const n = new THREE.Vector3(0, 1, 0), ex = new THREE.Vector3(1, 0, 0), ey = new THREE.Vector3(0, 0, -1), dir = (az, o = new THREE.Vector3()) => o.copy(ex).multiplyScalar(Math.cos(az * Math.PI / 180)).addScaledVector(ey, Math.sin(az * Math.PI / 180));
    const F = { n, ex, ey, dir, cuspAz: { RCC: -60, LCC: 60, NCC: 180 } }, pts = []; for (let y = 1200; y >= -140; y -= 40) pts.push(new THREE.Vector3(0, y, 0)); const path = new Path(pts, pts.map(() => 10)), ann = path.nearest(new THREE.Vector3(0, 0, 0)); path.setAzFrame(ann, ex, ey);
    this.views = views; this.scene = new THREE.Scene(); this.reg = new Registry(); this.F = F; const lm = { ann }; this.dev = new Device(this.scene, this.reg, F, { path, lm });
    this.S = { dev: { s: ann + DEV.noseL, sd: ann + DEV.noseL, lat: 0, flex: 0, roll: 0, drift: 0, f: 0, macro: 0, gap: 0, released: false, valveS: ann, h: 0, tilt: 0, sealed: false, leafOpen: 0 }, phase: 0, fx: null, pacing: 'off', sysZ: () => 0, path, lm, wire: { s: ann + 60, removed: false }, wireVer: 0, rootDelta: 0 }; this.ann = ann;
    const key = new THREE.DirectionalLight(0xfff3e6, 2.2), fill = new THREE.DirectionalLight(0xa9c6ff, 0.7), rim = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(120, 160, 200); fill.position.set(-200, 20, 120); rim.position.set(-60, 120, -220); this.scene.add(key, fill, rim, new THREE.HemisphereLight(0xeaf1ff, 0x39404d, 0.5)); this.scene.environment = views.env; this.scene.environmentIntensity = 0.95;
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false })); this.shadow.rotation.x = -Math.PI / 2; this.shadow.renderOrder = -10; this.scene.add(this.shadow);
    this.cam = new THREE.PerspectiveCamera(28, 1, 1, 2000); this.open = 1; this.show = 1; this.yaw = 0.5; this.pitch = 0.16; this.zoom = 1; this.spin = true; this.title = false; this.pad = this.padS = 0;   // pad: pixels at the bottom kept free for the card that explains a part
  }
  // open 0 = crimped in the capsule, 0..1 = capsule coming back, 1..1.35 = released, delivery system leaving
  setOpen(v) { this.open = clamp(v, 0, 1.35); }
  drag(dx, dy) { this.spin = false; this.yaw -= dx * 0.008; this.pitch = clamp(this.pitch + dy * 0.007, -1.35, 1.35); }
  render(dt, t) {
    const V = this.views, r = V.r, d = this.S.dev, W = V._W, H = V._H, k = 1 - Math.exp(-dt * 7); this.show = lerp(this.show, this.open, Math.abs(this.show - this.open) < 0.002 ? 1 : k); const rel = this.show >= 0.999, out = clamp((this.show - 1) / 0.35, 0, 1); if (this.spin) this.yaw += dt * 0.28;
    d.f = Math.min(1, this.show); d.released = rel; d.sealed = rel; d.leafOpen = rel ? lerp(d.leafOpen, 1, clamp(dt * 1.5, 0, 1)) : 0; const s = this.ann + DEV.noseL - (rel ? smooth(0, 1, out) * 160 : 0); if (rel) d.valveS = this.ann; d.s = d.sd = s; this.S.wire.s = this.ann + (rel ? 60 : 60); this.S.wire.removed = this.title || (rel && out > 0.6);
    this.dev.update(this.S, dt); this.reg.setMode('anat'); const hide = rel && out > 0.98; for (const p of ['capsule', 'capsuleMarker', 'innerShaft', 'innerMarker', 'nosecone', 'outerShaft', 'sheath']) for (const o of this.dev.parts[p]) o.visible = o.visible && !hide; if (this.S.wire.removed) this.dev.wireMesh.visible = false;
    const c = this.cam, asp = W / H, slim = this.title && W < 620, side = this.title && asp > 1.05 && !slim, focus = new THREE.Vector3(0, rel ? 23.5 : lerp(14, 22, this.show), 0), dist = (this.title ? (slim ? 200 : asp > 1.05 ? 150 : 205) : rel && hide ? (asp < 1.3 ? 136 : 124) : 178) / this.zoom * (asp < 1 && !this.title ? 1.12 : 1); this.dist = this.dist ? lerp(this.dist, dist, k * 0.6) : dist;
    this.padS = lerp(this.padS, this.title ? 0 : Math.min(this.pad, H * 0.45), k); const pad = this.padS;
    const cp = Math.cos(this.pitch); c.position.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).multiplyScalar(this.dist * H / (H - pad)).add(focus); c.up.set(0, 1, 0); c.lookAt(focus); c.aspect = asp; if (slim) c.setViewOffset(W, H, -W * 0.25, H * 0.165, W, H); else if (side) c.setViewOffset(W, H, -W * (H < 480 ? 0.31 : 0.22), 0, W, H); else if (this.title) c.setViewOffset(W, H, 0, H * 0.27, W, H); else if (pad > 1) c.setViewOffset(W, H, 0, pad / 2, W, H); else c.clearViewOffset(); c.updateProjectionMatrix(); this.shadow.position.set(0, -2.2, 0); this.shadow.visible = rel && this.pitch > -0.1;
    r.setRenderTarget(null); r.setScissorTest(false); r.setViewport(0, 0, W, H); r.clear(); r.render(V.pBg.s, V.qcam); r.clearDepth(); r.render(this.scene, c); V.ctx.setTransform(1, 0, 0, 1, 0, 0); V.ctx.clearRect(0, 0, V.dom.ov.width, V.dom.ov.height); void t;
  }
  pick(nx, ny) { const rc = new THREE.Raycaster(); rc.setFromCamera({ x: nx, y: ny }, this.cam); const objs = []; for (const id in this.dev.parts) for (const o of this.dev.parts[id]) if (o.visible) { if (!o.isInstancedMesh && o.geometry) o.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 5000); objs.push(o); } const h = rc.intersectObjects(objs, false)[0]; return h ? h.object.userData.part : null; }
}
export const benchHeight = (f) => PH.expandedCoord(PH.mmFromFraction(f));
export { PARTS };
