// The guide and "Show me" in Node: every step can be finished by following the guide, and doing so gives a clean case.
import { buildFrame, buildPaths } from '../src/anatomy.js';
import { Sim, PHASES } from '../src/sim.js';
import { guide, Demo, TASKS, VIEWS } from '../src/guide.js';
import { computeScore } from '../src/scoring.js';
const F = buildFrame(), P = buildPaths(F); let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const fresh = (seed, cfg = {}) => { const s = new Sim(F, P); s.cfg.assist = true; if (seed) s.cfg.seed = seed; Object.assign(s.cfg, cfg); s.reset(true); s.started = true; return s; };
// follow the guide by letting the demo do every step, without marking the steps as shown
const follow = (s, max = 240) => { const d = new Demo(s), seen = new Set(), t0 = s.time; let last = 0; const times = {}; while (!s.finished && s.time - t0 < max) { if (!d.on) { d.start(); last = s.time; } const ph = s.phase; const g = guide(s).now; if (g) seen.add(ph + ':' + g.id); d.tick(1 / 30); s.update(1 / 30); if (s.phase !== ph) { times[ph] = +(s.time - last).toFixed(0); last = s.time; } } if (d.on) d.stop(); s.flags.shown = {}; s.score = computeScore(s); return { seen, times }; };

console.log('== wording ==');
for (const n in TASKS) for (const t of TASKS[n]) { ok(t.label.length <= 34 && t.why.length <= 330, `${n}:${t.id} short label (${t.label.length}) and why (${t.why.length})`); }
ok(PHASES.every(p => p.short.length <= 8 && p.goal.length < 90), 'step names fit the header');

console.log('== following the guide gives a clean case ==');
for (const seed of [undefined, 1, 2, 3, 4, 5, 6, 7]) {
  const s = fresh(seed), { times } = follow(s); const bad = s.score.rows.filter(r => !r.pass).map(r => `${r.title}: ${r.result}`);
  ok(s.finished && s.score.passed === s.score.total, `patient ${seed ?? 'default'}: ${s.score.passed}/${s.score.total}, NCC ${s.flags.finalDepthNcc?.toFixed(1)} LCC ${s.flags.finalDepthLcc?.toFixed(1)} mm, ${s.time.toFixed(0)} s ${JSON.stringify(times)} ${bad.join(' | ')}`);
  ok(!s.ev.some(e => e.type === 'fail'), `patient ${seed ?? 'default'}: no fluoroscopy problem on the way`);
}
console.log('== starting at a later step ==');
for (let n = 2; n <= 9; n++) { const out = []; let rows = ''; for (const seed of [undefined, 1, 2, 3, 4, 5, 6, 7]) { const s = fresh(seed); if (!s.act.startAt(n) || s.phase !== n) out.push(`patient ${seed}: at step ${s.phase}`); follow(s); if (!s.finished || s.score.passed !== s.score.total || s.score.skipped.length) out.push(`patient ${seed ?? 'default'}: ${s.score && s.score.rows.filter(r => !r.pass).map(r => `${r.title}: ${r.result}`)}`); rows = s.score && s.score.rows.map(r => r.id).join(); }
  ok(!out.length, `from step ${n}, following the guide gives a clean case in all eight patients (${rows}) ${out.join(' | ')}`); }
{ const s = fresh(); s.act.startAt(5); ok(!s.act.startAt(7) && s.phase === 5, 'only a fresh case can open at a later step'); s.act.skipPhase(); while (s.phase < 9) s.act.skipPhase(); s.act.finishNow(); ok(s.score.passed < s.score.total && s.score.skipped.map(q => q.phase).join() === '5,6,7,8,9', 'steps skipped after that still count as misses'); }
console.log('== a valve that lands badly can be rescued by following the guide ==');
for (const [name, z] of [['too deep', 2.6], ['too high', -1.8]]) {
  const s = fresh(); const d = new Demo(s); while (s.phase < 5) { if (!d.on) d.start(); d.tick(1 / 30); s.update(1 / 30); } d.stop(); s.dev.s += z; s.input = { deploy: 1 }; let g = 0; while (s.phase === 5 && g++ < 4000) s.update(1 / 30); s.input = {};
  s.act.setCarm(VIEWS.three.t.lao, VIEWS.three.t.cra); s.update(1 / 30); const n = guide(s).now; ok(n && n.id === 'redo', `${name}: at 80% the guide says to re-sheath fully ("${n && n.text}")`);
  const { seen } = follow(s); ok(seen.has('5:gap'), `${name}: it then has you close the gap with the MICRO wheel`); ok(s.finished && s.flags.finalDepthNcc >= 3 && s.flags.finalDepthNcc <= 4.5 && s.flags.finalDepthLcc >= 2.5 && s.score.passed >= 8, `${name}: second attempt lands at NCC ${s.flags.finalDepthNcc?.toFixed(1)} / LCC ${s.flags.finalDepthLcc?.toFixed(1)} mm, ${s.score.passed}/${s.score.total}`);
}
console.log('== Show me ==');
{ const s = fresh(), d = new Demo(s); d.start(); let g = 0; while (d.on && g++ < 4000) { d.tick(1 / 30); s.update(1 / 30); } ok(s.phase === 2 && s.flags.shown[1] && !d.on, 'Show me does one step, then hands back'); ok(s.cfg.assist === true && !s.input.adv, 'inputs are released');
  const sc = computeScore(s, true); ok(sc.shown.length === 1 && !sc.rows.find(r => r.id === 'iliac').pass, 'a shown step is listed as shown, not as passed'); }
{ const s = fresh(); s.act.setPacing('fast'); ok(/rapid pacing/i.test(s.note), 'rapid pacing is questioned by default: ' + s.note); }
console.log(`guide: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
