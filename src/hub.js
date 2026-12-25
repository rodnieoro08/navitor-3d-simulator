// The home screen: who is training, the case (whole, or from one step), the real handle and the results so far. The valve in the middle is the bench (src/bench.js):
// it opens and closes with the deployment wheel of a connected handle, so the handle can be seen to work before a case is started.
import { $, $$, el, set, tog, store } from './dom.js';
import { PHASES } from './sim.js';
import { summary } from './session.js';
import { drawing, moveDrawing } from './handle-ui.js';

const PARTS = [['Getting there', 1, 4], ['The landing', 5, 7], ['Getting out', 8, 9]], OPEN = 1.35, FOLLOW = 8;
const NAMES = { wheel: 'Wheel', lock: 'Lock', slide: 'Slide', micro: 'MICRO', roll: 'Turning', advance: 'Push and pull' };

export class Hub {
  constructor(ui, app, bench) {
    this.ui = ui; this.app = app; this.bench = bench; this.moved = 1e9; this.last = null; this.key = '';
    $('#hubHandle').innerHTML = drawing('hub'); this.pic = $('#hubHandle svg');
    $('#hubSteps').innerHTML = '<p>Or start at one step. The simulator does the ones before it for you.</p>' + PARTS.map(([name, a, b]) => `<section style="--n:${b - a + 1}"><h2>${name}</h2><div>${PHASES.slice(a - 1, b).map(p => `<button type="button" data-step="${p.n}" aria-label="Start at step ${p.n}: ${p.name}"><i></i><b>${p.n}</b><span>${p.name}</span></button>`).join('')}</div></section>`).join('');
    $$('#hubSteps button').forEach(b => { b.onclick = () => app.start('guided', +b.dataset.step); });
    const pat = $('#hubPatient'); app.patients.forEach((_, i) => { const o = el('option'); o.value = i; o.textContent = `${i + 1} of ${app.patients.length}`; pat.append(o); }); pat.onchange = () => { app.patient = +pat.value; };
    const who = $('#hubWho'); who.oninput = () => { store.set('trainee', who.value.trim()); this.results(); };
    $('#contBtn').onclick = () => app.resume(); $('#hubMenu').onclick = () => ui.openMenu(); $('#hubCases').onclick = () => ui.showCases(who.value.trim()); $('#hubNotice').onclick = () => { $('#ackBox').hidden = false; $('#ack').focus(); };
    const full = $('#hubFull'), root = document.documentElement; full.hidden = !document.fullscreenEnabled; full.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => { }); document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement; full.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); full.classList.toggle('in', on); });
  }
  // each time the home screen opens
  show() {
    const S = this.ui.sim, going = S.started && !S.finished; $('#hubWho').value = store.get('trainee', ''); $('#hubPatient').value = this.app.patient; $('#ackBox').hidden = $('#ack').checked;
    const c = $('#contBtn'); c.hidden = !going; if (going) c.textContent = `Continue at step ${S.phase} of 9`; $('#startBtn').classList.toggle('go', !going); $('#startBtn').textContent = going ? 'Start a new guided case' : 'Start guided case'; this.moved = 1e9; this.last = null; this.results(); this.refresh(0);
  }
  results() { // names are typed by people, so they only ever go in as text
    const name = store.get('trainee', ''), all = store.get('cases', []), s = summary(all, name), box = $('#hubResults'); tog(box, 'none', !s.count); $('#hubCases').hidden = !all.length; $('#resTitle').textContent = name ? `Results for ${name}` : 'Results'; $('#resNone').textContent = all.length ? 'No finished cases under this name yet.' : 'Finish a case and its score appears here.'; if (!s.count) return;
    $('#resLast').textContent = `${s.last.passed}/${s.last.total}`; $('#resBest').textContent = s.best ? `${s.best.passed}/${s.best.total}` : '–'; $('#resCount').textContent = s.count;
    $('#resBars').replaceChildren(...s.recent.map((c, i) => { const b = el('i', i === s.recent.length - 1 ? 'last' : ''); b.style.height = `${Math.max(4, 100 * c.passed / c.total)}%`; b.title = `${new Date(c.at).toLocaleDateString([], { day: 'numeric', month: 'short' })}: ${c.passed}/${c.total}${c.from > 1 ? `, from step ${c.from}` : ''}`; return b; }));
    $('#resBars').setAttribute('aria-label', `Scores of the last ${s.recent.length} cases, oldest first: ${s.recent.map(c => `${c.passed} of ${c.total}`).join(', ')}`); $('#resWork').textContent = s.weak ? `Missed most often: ${s.weak.charAt(0).toLowerCase() + s.weak.slice(1)}` : 'Nothing missed in the last cases.';
  }
  // about 15 times a second, with the rest of the interface
  refresh(dt = 0.055) {
    if (this.ui.root.dataset.screen !== 'title') return;
    const hw = this.ui.hw, st = hw.h.status, L = hw.h.live, live = st.state === 'live' && !!L, quiet = hw.using && hw.quiet > 0.5;
    // where the valve may stand: the free part of the screen, in pixels of the picture behind it
    const a = $('#hubView').getBoundingClientRect(), b = $('#stage').getBoundingClientRect(), y = a.top - b.top + $('#title').scrollTop; this.bench.room = { x: a.left - b.left, y, w: a.width, h: Math.max(60, a.height) };
    this.moved += dt; if (live && L.wheel !== null) { if (this.last && Math.abs(L.wheel - this.last) > 0.003 || L.wheel > 0.02) this.moved = 0; this.last = L.wheel || 1e-9; } const follow = live && L.wheel !== null && this.moved < FOLLOW; this.bench.setOpen(follow ? (L.wheel > 0.985 ? OPEN : L.wheel) : OPEN); set($('#hubFollow'), 'hid', !follow); if (follow) set($('#hubFollow'), 'text', `Valve ${Math.round(L.wheel * 100)}% open, from the wheel in your hand`);
    if (live) moveDrawing(this.pic, L, hw.recent(L)); else moveDrawing(this.pic, null, []);
    const working = () => { if (hw.on('wheel')) return 'Turn the wheel: the valve follows.'; const names = Object.keys(NAMES).filter(k => hw.on(k)).map(k => NAMES[k]); return names.length ? `Ready: ${names.join(', ')}. Everything else is on the screen.` : 'Connected, but no part of the handle is being read yet.'; };
    const key = [live, quiet, st.kind, st.board, hw.key, hw.calibrated()].join(); if (key === this.key) return; this.key = key; const card = $('#hubReal'); tog(card, 'live', live && !quiet); tog(card, 'lost', quiet);
    set($('#hubState'), 'text', quiet ? 'No signal. Check the cable, or bring the window back into the picture.' : live ? hw.calibrated() ? working() : 'Connected. The end points still have to be set.' : hw.using ? 'Waiting for the first signal…' : 'Work the case with a real FlexNav handle, read by a camera or by the base unit. Without one, everything is on the screen.');
    $('#hubParts').replaceChildren(...(live ? Object.keys(NAMES).map(k => { const c = el('span', hw.on(k) ? 'ok' : ''); c.textContent = NAMES[k]; c.title = hw.on(k) ? 'Worked on the handle' : 'Worked on the screen'; return c; }) : []));
  }
}
