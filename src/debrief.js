// The landing, drawn after the case: how deep each side sat and how fast the capsule moved. Two graphs on one clock, never two scales on one graph.
import { SAFE, SAFE80 } from './session.js';
import { NCC_MIN, DEPTH_MAX } from './sim.js';

const L = 30, R = 62, TOP = 20, C = { n: '#3987e5', l: '#d95926' };
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const nice = (span, n) => { const raw = span / n, p = 10 ** Math.floor(Math.log10(raw)), m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
const path = (pts, x, y, k) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p[k]).toFixed(1)}`).join('');

export function landing(rec, W = 600) { // returns an element, or null when the valve was not deployed by the trainee
  const P = rec.points; if (P.length < 5) return null;
  const T = Math.max(P[P.length - 1].t, 1), x = (t) => L + t / T * (W - L - R), box = node('div', 'landing'), s = rec.summary();
  const tiles = node('div', 'tiles'); for (const [k, v] of [['Peak speed', `${s.peak.toFixed(1)} mm/s`], ['Time too fast', `${s.over.toFixed(1)} s`], ['Wheel moving', `${Math.round(s.seconds)} s`]]) { const t = node('div', 'tile'); t.append(node('span', '', k), node('b', '', v)); tiles.append(t); } box.append(tiles);
  const st = nice(T, W < 420 ? 4 : 6), xt = []; for (let t = 0; t <= T + 1e-6; t += st) xt.push(t);
  const chart = (H, lo, hi, ys, title, label, body) => {
    const y = (v) => TOP + (hi - Math.min(hi, Math.max(lo, v))) / (hi - lo) * (H - TOP - 30), g = node('figure', 'plot'), cap = node('figcaption'); cap.append(node('b', '', title)); g.append(cap);
    const marks = rec.marks.filter(m => m.k !== 'unlock').filter((m, i, A) => i === A.length - 1 || x(A[i + 1].t) - x(m.t) > 46).map(m => `<path d="M${x(m.t).toFixed(1)} ${TOP - 4}V${H - 30}" stroke="#8493a8"/><text x="${x(m.t).toFixed(1)}" y="11" text-anchor="middle">${m.label}</text>`).join('');
    g.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${ys.map(v => `<path d="M${L} ${y(v).toFixed(1)}H${W - R}" stroke="#2a3545"/><text x="${L - 7}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`).join('')}${xt.map(t => `<text x="${x(t).toFixed(1)}" y="${H - 8}" text-anchor="middle">${+t.toFixed(1)}${t === 0 ? ' s' : ''}</text>`).join('')}${marks}${body(y, H)}<path class="cross" d="" stroke="#f0f4fa" visibility="hidden"/></svg>`);
    box.append(g); return { y, H, cap, svg: g.querySelector('svg') };
  };
  // ---- depth. The valve only has a depth worth reading once it holds, so earlier points are left out
  const D = P.filter(p => p.f > 0.3), vals = D.flatMap(p => [p.n, p.l]), lo = Math.floor(Math.min(0, ...vals)), hi = Math.ceil(Math.max(6, ...vals)), last = D[D.length - 1];
  if (last) {
    const step = Math.max(1, nice(hi - lo, 4)), ys = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ys.push(v);
    // depth grows downward, as on the X-ray
    const flip = (v) => lo + hi - v, c = chart(200, lo, hi, ys.map(flip), 'Depth below the annulus, mm', `Depth of both sides while the valve opened. It ended at ${last.n.toFixed(1)} mm on the non-coronary side and ${last.l.toFixed(1)} mm on the left cusp side.`, (y) => {
      const top = y(flip(NCC_MIN)), bot = y(flip(DEPTH_MAX)); let yn = y(flip(last.n)), yl = y(flip(last.l)); if (Math.abs(yn - yl) < 15) { const m = (yn + yl) / 2, up = yl <= yn; yl = m + (up ? -7.5 : 7.5); yn = m + (up ? 7.5 : -7.5); }
      const line = (k) => D.map((p, i) => `${i && D[i - 1].t !== p.t ? 'L' : i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(flip(p[k])).toFixed(1)}`).join('');
      return `<rect x="${L}" y="${top.toFixed(1)}" width="${W - L - R}" height="${(bot - top).toFixed(1)}" fill="#5fe3b4" opacity=".13"/><text x="${L + 6}" y="${(bot - 5).toFixed(1)}">target</text>` + [['l', yl], ['n', yn]].map(([k, ty]) => `<path d="${line(k)}" fill="none" stroke="${C[k]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(last.t).toFixed(1)}" cy="${y(flip(last[k])).toFixed(1)}" r="4" fill="${C[k]}" stroke="#121822" stroke-width="2"/><text class="end" x="${(x(last.t) + 9).toFixed(1)}" y="${(ty + 4).toFixed(1)}">${last[k].toFixed(1)} mm</text>`).join('');
    });
    c.svg.querySelectorAll('text[text-anchor=end]').forEach((t, i) => { t.textContent = ys[i]; }); // the scale is turned over, so its labels are too
    const key = node('span', 'key'); for (const [k, name] of [['n', 'Non-coronary side'], ['l', 'Left cusp side']]) { const i = node('i'); i.style.background = C[k]; key.append(i, name); } c.cap.append(key); 
  }
  // ---- speed
  const top = Math.max(SAFE * 1.6, Math.ceil(rec.peak + 0.5)), bottom = Math.min(0, Math.floor(Math.min(...P.map(p => p.v)))), step = nice(top - bottom, 4), ys = []; for (let v = Math.ceil(bottom / step) * step; v <= top; v += step) ys.push(v);
  const at80 = rec.marks.find(m => m.k === 'unlock'), x80 = at80 ? x(at80.t) : W - R;
  chart(170, bottom, top, ys, 'Capsule speed, mm/s', `Speed of the capsule. The peak was ${s.peak.toFixed(1)} mm per second and the safe limit is ${SAFE}.`, (y) => `<path d="${path(P, x, y, 'v')}" fill="none" stroke="${C.n}" stroke-width="2" stroke-linejoin="round"/><path d="M${L} ${y(SAFE).toFixed(1)}H${x80.toFixed(1)}V${y(SAFE80).toFixed(1)}H${W - R}" fill="none" stroke="#b4c0d0" stroke-width="1.5" stroke-dasharray="6 4"/><text class="end" x="${W - R + 9}" y="${(y(at80 ? SAFE80 : SAFE) + 4).toFixed(1)}">limit ${at80 ? SAFE80 : SAFE}</text>`);
  // ---- one crosshair through both graphs
  const tip = node('div', 'tip'); tip.hidden = true; box.append(tip); const svgs = [...box.querySelectorAll('svg')];
  const show = (i) => { const p = P[i], X = x(p.t).toFixed(1); svgs.forEach(q => { const c = q.querySelector('.cross'); c.setAttribute('d', `M${X} ${TOP - 4}V${q.viewBox.baseVal.height - 30}`); c.setAttribute('visibility', 'visible'); }); tip.hidden = false; tip.replaceChildren(node('b', '', `${p.v.toFixed(1)} mm/s`), node('span', '', `${p.t.toFixed(1)} s, wheel at ${Math.round(p.f * 100)}%`)); if (p.f > 0.3) tip.append(node('span', '', `Non-coronary ${p.n.toFixed(1)} mm`), node('span', '', `Left cusp ${p.l.toFixed(1)} mm`)); };
  const hide = () => { tip.hidden = true; svgs.forEach(q => q.querySelector('.cross').setAttribute('visibility', 'hidden')); }; let cur = P.length - 1;
  for (const q of svgs) { q.tabIndex = 0; q.addEventListener('pointermove', (e) => { const b = q.getBoundingClientRect(), t = ((e.clientX - b.left) / b.width * W - L) / (W - L - R) * T; cur = P.reduce((m, p, i) => (Math.abs(p.t - t) < Math.abs(P[m].t - t) ? i : m), 0); show(cur); }); q.addEventListener('pointerleave', hide); q.addEventListener('focus', () => show(cur)); q.addEventListener('blur', hide); q.addEventListener('keydown', (e) => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k) return; e.preventDefault(); e.stopPropagation(); cur = Math.max(0, Math.min(P.length - 1, cur + k)); show(cur); }); }
  // ---- the same numbers as a table
  const det = node('details'), tb = node('table'), every = Math.max(1, Math.ceil(P.length / 40)); det.append(node('summary', '', 'See the numbers')); tb.insertAdjacentHTML('beforeend', '<thead><tr><th>Time, s</th><th>Wheel</th><th>Speed, mm/s</th><th>Non-coronary, mm</th><th>Left cusp, mm</th></tr></thead>'); const body = node('tbody'); P.forEach((p, i) => { if (i % every && i !== P.length - 1) return; const tr = node('tr'); for (const v of [p.t.toFixed(1), Math.round(p.f * 100) + '%', p.v.toFixed(1), p.f > 0.3 ? p.n.toFixed(1) : '–', p.f > 0.3 ? p.l.toFixed(1) : '–']) tr.append(node('td', '', v)); body.append(tr); }); tb.append(body); const wrap = node('div'); wrap.append(tb); det.append(wrap); box.append(det);
  return box;
}

