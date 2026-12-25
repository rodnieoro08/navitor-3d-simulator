// The home screen: starting a whole case or one step, coming home and going on, the handle turning the valve, the results, and the layout from phone to desktop.
import path from 'path'; import { open } from './pw.mjs'; import { SENSOR } from '../src/handle/protocol.js';
const URL0 = 'file://' + path.resolve('index.html') + '?test', browser = await open(); let pass = 0, fail = 0; const errors = [];
const ok = (c, t) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + t); };
const CASE = (passed, more = {}) => ({ at: new Date(2026, 11, 20, 9).toISOString(), trainee: 'Ana', mode: 'guided', from: 1, input: 'screen', passed, total: 11, majors: 0, seconds: 300, ncc: 3, lcc: 3, peak: 1, shown: [], skipped: [], missed: ['Wire control'], ...more });
async function page(w, h, touch = false, seed = null) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch }), p = await c.newPage(); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text()));
  if (seed) await p.addInitScript(s => { if (sessionStorage.seeded) return; sessionStorage.seeded = 1; for (const k in s) localStorage.setItem('tavi-' + k, JSON.stringify(s[k])); }, seed);
  await p.goto(URL0); await p.waitForFunction(() => window.__sim); return p;
}
const tick = (p, s = 0.3) => p.evaluate((s) => { const T = window.__sim; for (let i = 0; i < 8; i++) T.draw(); T.step(s); T.draw(); T.ui.refresh(); }, s), text = (p, s) => p.$eval(s, e => e.textContent), scr = (p) => p.$eval('#app', e => e.dataset.screen);

console.log('== starting ==');
{ const p = await page(1280, 800); ok(await p.$eval('#startBtn', b => b.disabled) && await p.$$eval('#hubSteps button', L => L.length === 9 && L.every(b => b.disabled)), 'nothing starts before the notice is accepted');
  await p.click('#ack'); ok(await p.$$eval('#hubSteps button', L => L.every(b => !b.disabled)), 'after that every step can be started');
  await p.click('#hubSteps [data-step="5"]'); await tick(p); ok(await p.evaluate(() => { const S = window.__sim.sim; return S.phase === 5 && S.chk.alignConfirmed && Object.keys(S.flags.skipped).length === 0; }), 'step 5 opens at the landing, with nothing marked as skipped');
  await p.click('#btnHome'); await tick(p); ok(await scr(p) === 'title' && /step 5/.test(await text(p, '#contBtn')), 'Home keeps the case: continue at step 5'); const t0 = await p.evaluate(() => window.__sim.sim.time); await tick(p, 2); ok(await p.evaluate(() => window.__sim.sim.time) === t0, 'the case waits while the home screen is open');
  await p.click('#contBtn'); ok(await scr(p) === 'case' && await p.evaluate(() => window.__sim.sim.phase === 5), 'and goes on where it was');
  await p.evaluate(() => { const S = window.__sim.sim; while (S.phase < 9) S.act.skipPhase(); S.act.finishNow(); window.__sim.ui.refresh(); }); ok(/Started at step 5/.test(await text(p, '#overall')) && !(await p.$('#scoreRows [data-id=iliac]')), 'the score sheet says where the case started and leaves out the steps before');
  await p.click('#scHome'); await tick(p); ok(await scr(p) === 'title' && await p.$eval('#contBtn', e => e.hidden) && await text(p, '#resCount') === '1', 'home from the score sheet: the result is there, and no case to continue');
  await p.selectOption('#hubPatient', '3'); await p.click('#soloBtn'); ok(await p.evaluate(() => window.__sim.sim.cfg.seed === 3 && window.__sim.ui.mode === 'solo' && window.__sim.sim.phase === 1), 'another patient, on my own, from step 1');
  await p.click('#btnMenu'); await p.click('#mHome'); ok(await scr(p) === 'title', 'home from the menu'); await p.click('#hubMenu'); ok(!(await p.$('#mRestart')) && !!(await p.$('#mSound')), 'settings open from the home screen'); await p.click('#mResume'); ok(await scr(p) === 'title', 'and close back onto it');
  await p.click('#exploreBtn'); await tick(p); ok(await scr(p) === 'bench', 'the valve on its own opens'); await p.click('#bClose'); ok(await scr(p) === 'title', 'and closes back home'); await p.context().close(); }

console.log('== the handle on the home screen ==');
{ const p = await page(1280, 800, false, { ack: true }); await p.click('#handleBtn'); await p.evaluate(async () => { const T = window.__sim; await T.handle.connect('test'); T.ui.refresh(); T.ui.closeSheet(); }); await tick(p); ok(await p.$eval('#hubReal', e => e.classList.contains('live')) && await p.$$eval('#hubParts .ok', L => L.length) === 6, 'a connected handle shows as connected, with the parts it works');
  const turn = (v) => p.evaluate((v) => { const t = window.__sim.handle.test; t.turns = t.full * v; }, v);
  await turn(0.4); await tick(p, 0.5); await tick(p, 0.5); ok(/40% open/.test(await text(p, '#hubFollow')), `turning the wheel opens the valve on the home screen (${await text(p, '#hubFollow')})`); await p.context().close(); }

{ const p = await page(1280, 800, false, { ack: true }); await p.click('#handleBtn'); await p.evaluate(async (bit) => { const T = window.__sim; await T.handle.connect('test'); T.handle.test.sensors = bit; T.ui.closeSheet(); }, SENSOR.shaft); await tick(p); await tick(p);
  ok(await text(p, '#hubState') === 'Ready: Push and pull. Everything else is on the screen.' && await p.$$eval('#hubParts .ok', L => L.length) === 1, `with only the base unit, the card names what works (${await text(p, '#hubState')})`); await p.context().close(); }

console.log('== results ==');
{ const p = await page(1280, 800, false, { ack: true, trainee: 'Ana', cases: [CASE(8, { from: 5, total: 9 }), CASE(10), CASE(6), CASE(11, { trainee: '<img src=x onerror=alert(1)>' })] });
  ok(await text(p, '#resLast') === '8/9' && await text(p, '#resBest') === '10/11' && await text(p, '#resCount') === '3', 'last case, best whole case and number of cases are the trainee\'s own'); ok(/wire control/.test(await text(p, '#resWork')), 'what was missed most is named');
  await p.fill('#hubWho', '<img src=x onerror=alert(1)>'); ok(await text(p, '#resCount') === '1' && !(await p.$('#title img')), 'a name only ever goes in as text'); await p.fill('#hubWho', 'Bo'); ok(await p.$eval('#hubResults', e => e.classList.contains('none')), 'a new trainee starts with no results');
  await p.fill('#hubWho', 'Ana'); await p.click('#hubCases'); ok(await p.$$eval('.cases tbody tr', L => L.length) === 3, 'All results opens on this trainee'); await p.context().close(); }

console.log('== every size ==');
for (const [n, w, h, t] of [['desktop', 1440, 900], ['laptop', 1280, 640], ['tablet', 1024, 768, 1], ['tablet upright', 820, 1180, 1], ['phone', 360, 640, 1], ['phone on its side', 734, 340, 1]]) for (const first of [true, false]) {
  const p = await page(w, h, !!t, first ? null : { ack: true, trainee: 'Ana', cases: [CASE(8), CASE(10)] }); await tick(p);
  const r = await p.evaluate(() => { const T = document.querySelector('#title'), out = [], box = (e) => e.getBoundingClientRect(), vis = (e) => e.offsetParent && box(e).width > 0;
    if (T.scrollWidth > T.clientWidth + 1) out.push('sideways scroll'); for (const b of T.querySelectorAll('button,input,select')) if (vis(b) && b.id !== 'ack') { const q = box(b); if (q.left < -1 || q.right > innerWidth + 1) out.push('outside: ' + b.id); if (q.height < (b.classList.contains('link') ? 30 : 40)) out.push(`small: ${b.id} ${q.height}`); if (b.scrollWidth > b.clientWidth + 2 && b.tagName === 'BUTTON') out.push('cut: ' + (b.id || b.textContent)); }
    const A = [...T.children].filter(e => vis(e)); for (const e of A) if (e.scrollHeight > e.clientHeight + 3) out.push(`spills over: ${e.id || e.className} ${e.scrollHeight - e.clientHeight}`); for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) { const a = box(A[i]), b = box(A[j]), x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); if (x > 2 && y > 2) out.push(`overlap: ${A[i].id || A[i].className} / ${A[j].id || A[j].className} ${Math.round(y)}`); }
    return { out, start: box(document.querySelector('#startBtn')).bottom <= innerHeight }; });
  ok(!r.out.length, `${n}, ${first ? 'first visit' : 'with results'}: nothing overlaps, is cut or falls outside ${r.out.join('; ')}`); if (!first) ok(r.start, `${n}: the start button is in view without scrolling`); await p.context().close(); }

ok(!errors.length, 'no errors in the console: ' + errors.slice(0, 3).join(' | ')); await browser.close(); console.log(`hub: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
