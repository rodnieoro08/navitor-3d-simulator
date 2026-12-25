// Score sheet: one plain sentence of feedback for every miss.
const fx = (x, n = 1) => (Math.round(x * 10 ** n) / 10 ** n).toFixed(n);
export function computeScore(sim, provisional = false) {
  const fl = sim.flags, chk = sim.chk, rows = [];
  const row = (id, title, pass, result, feedback, major = false) => rows.push({ id, title, pass, result, feedback: pass ? '' : feedback, major });
  const depthRow = (id, title, h0, side, min) => {
    const h = Math.max(-40, Math.min(40, h0)), capped = Math.abs(h0) > 40, pass = h >= min && h <= 4.5, high = h < min;
    const far = h < -1 ? 'The valve opened above the annulus, in the aortic root or the ascending aorta. It can move into the aorta or leak badly, and may need a snare or a second valve. ' : h > 8 ? 'The valve opened deep in the left ventricle. It can embolise or block the mitral valve, and may need a snare or surgery. ' : '';
    row(id, title, pass, capped ? `More than 40 mm ${h0 < 0 ? 'above' : 'below'} the annulus (target 3 mm)` : `${fx(Math.abs(h))} mm ${h < 0 ? 'ABOVE' : 'below'} the annulus (target 3 mm, ${min} to 4.5 is fine)`,
      far + (high ? `${fx(h)} mm at the ${side} is too high: risk of leak and of the valve moving up. Re-sheath fully, start a little lower and let it settle at 3 mm.` : `${fx(h)} mm at the ${side} is too deep: it presses on the membranous septum, so the pacemaker risk goes up. Re-sheath fully and start a little higher.`));
  };
  depthRow('depthNcc', 'Depth, non-coronary side', fl.finalDepthNcc ?? 0, 'non-coronary cusp', 3);
  depthRow('depthLcc', 'Depth, left cusp side', fl.finalDepthLcc ?? 0, 'left cusp', 2.5);
  const al = Math.abs(fl.finalAlign ?? 99);
  row('align', 'Posts lined up with the commissures', al <= 15 && chk.alignConfirmed && !fl.skipNoMarker && !fl.deployNoView && !fl.deployNoMarker, `${fx(al, 0)}° off the native commissures${chk.alignConfirmed ? '' : ', not re-checked at the annulus'}${fl.skipNoMarker ? ', marker was off the annulus' : ''}${fl.deployNoView ? ', deployed outside the cusp-overlap view' : ''}${fl.deployNoMarker ? ', deployed with the marker off the annulus' : ''}`,
    [fl.deployNoView && 'You started to deploy outside the cusp-overlap view, so the landing was not judged on a flat annulus.', fl.deployNoMarker && 'You started to deploy with the marker off the annulus.', fl.skipNoMarker && 'You left the crossing step with the marker off the annulus.', !chk.alignConfirmed && 'Always re-check the posts at the annulus before you deploy: one marker alone on the right, two overlapped on the left.' + (fl.alignSkipped ? ' You continued without that check.' : ''), al > 15 && `The posts finished ${fx(al, 0)}° off, so a post can sit in front of a coronary and make it hard to reach later.`].filter(Boolean).join(' '));
  row('rot', 'Rotation set before the arch', fl.rotSetDesc && !(fl.hardRot > 0), fl.rotSetDesc ? `Set to within ${fx(fl.rotErrDesc, 0)}°. The arch shifted it by ${fx(Math.abs(sim.driftTotal), 0)}°` : 'Not set', fl.hardRot > 0 ? 'You wound the shaft up. Stop, let it unwind and take the short way round.' : 'Set the markers in the descending aorta, 2 on the inner curve and 1 on the outer, then check again at the annulus.');
  const spOk = !fl.major80 && chk.secondView && !(fl.partialDeepRecapture > 0) && !(fl.resheathOverLimit > 0);
  row('stop80', 'Check at the 80% stop', spOk, fl.major80 ? 'Unlocked without the 3-cusp check' : fl.partialDeepRecapture > 0 ? 'Repositioned after a partial re-sheath' : fl.resheathOverLimit > 0 ? `Re-sheathed ${fl.recapAttempts} times (IFU limit 2)` : chk.secondView ? 'Both sides and the posts confirmed in the 3-cusp view' : 'Not checked in the 3-cusp view',
    fl.major80 ? 'You went past 80% without the 3-cusp view, so nobody checked the left cusp side before the point of no return.' : fl.partialDeepRecapture > 0 ? 'To reposition, the IFU says to re-sheath the valve fully first.' : !chk.secondView && !(fl.resheathOverLimit > 0) ? 'Before you unlock, look at both sides in the 3-cusp view and confirm the depth.' : 'The IFU allows two re-sheaths. After that the system comes out, and a new valve and delivery system go in.', fl.major80);
  const wireEv = (fl.wireLostN || 0) + (fl.wireApex || 0) + (fl.wirePulled || 0), wireOk = wireEv === 0 && (fl.stabAt80 ?? 1) >= 0.45 && !fl.deployNoHold;
  row('wire', 'Wire control', wireOk, wireEv ? `${wireEv} wire problem${wireEv > 1 ? 's' : ''}` : fl.deployNoHold ? 'Deployment started with the wire loose' : `Wire held. Stability at 80%: ${fx((fl.stabAt80 ?? 1) * 100, 0)}%`,
    fl.deployNoHold && !wireEv ? 'Fix the wire before the first turn of the wheel.' : wireEv ? 'The wire moved when it should not. It is your rail: hold it every time the system moves.' : 'Your hands were unsteady while the valve opened. Keep gentle forward pressure on the system and light tension on the wire.');
  const relOk = !!fl.wireMidAtUnlock && !!fl.neutralAtUnlock && !!chk.tabs && !fl.tabsUnchecked;
  row('release', 'Release routine', relOk, relOk ? 'Wire at mid-ventricle, system neutral, tabs checked in two views' : [!fl.wireMidAtUnlock && 'wire not at mid-ventricle', !fl.neutralAtUnlock && 'system not neutral', (!chk.tabs || fl.tabsUnchecked) && 'tabs not checked in two views'].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase()),
    'Before release, pull the wire back to the middle of the ventricle and take the push and pull off the system. After release, look at the three tabs in two views at right angles before you pull back.');
  const skipPos = !!(fl.skipNoCross || fl.skipNoCentre || fl.deployNoCross || fl.deployOffCentre), ev = (fl.frameCatch || 0) + (fl.nosecWheelTry || 0) + (fl.archScrape || 0) + (fl.macroEarly || 0), noseOk = ev === 0 && !skipPos;
  row('nose', 'Path of the nosecone', noseOk, noseOk ? 'Central all the way, and closed in the descending aorta' : ev === 0 ? (fl.skipNoCross || fl.deployNoCross ? 'Moved on before the valve was crossed' : 'Moved on with the shaft off-centre') : [[fl.frameCatch, 'caught the valve'], [fl.nosecWheelTry, 'wrong wheel used to close it'], [fl.archScrape, 'rode the outer curve'], [fl.macroEarly, 'tried to close it too early']].filter(([n]) => n > 0).map(([n, t]) => (n > 1 ? `${t} (${n} times)` : t)).join(', ').replace(/^./, (c) => c.toUpperCase()),
    ev === 0 ? (fl.skipNoCross || fl.deployNoCross ? 'Cross first with the wire held, then centre the shaft and set the marker before you go on.' : 'An off-centre shaft pushes the valve to one side. Centre it before you deploy.') : fl.frameCatch > 0 ? 'The open nosecone caught the valve. Keep the wire in the ventricle, centre the tip, and pull back slowly.' : fl.macroEarly > 0 ? 'Pull the open system back into the descending aorta first. Only there close the nosecone.' : fl.nosecWheelTry > 0 ? 'The deployment wheel never closes the nosecone. The macro slide does.' : 'Put tension on the wire earlier so the capsule stays in the middle of the arch.');
  row('iliac', 'Through the iliacs', !(fl.iliacEvents > 0), fl.iliacEvents ? `${fl.iliacEvents} problem${fl.iliacEvents > 1 ? 's' : ''} in the iliac` : 'No force, no scrape, no kink', 'You pushed, scraped or kinked in the iliac. Keep the capsule central, add a slow twist and let the system find its way.');
  const clOk = fl.iliacAngioEnd && fl.preclose >= 2 && !(fl.closureFail > 0) && fl.hemostasis;
  row('closure', 'Closing the artery', clOk, clOk ? 'Angiogram, two closure devices, no bleeding' : 'Not completed in order', fl.closureFail > 0 ? 'The order is: angiogram, two closure devices, then check the bleeding has stopped.' : 'Finish the closing steps in order.');
  // ---- a case that opened at a later step: only what the learner did from there on is on the sheet
  const from = fl.startAt || 1, LAST = { iliac: 1, rot: 2, align: 5, depthNcc: 5, depthLcc: 5, stop80: 6, wire: 8, release: 8, nose: 8, closure: 9 }; for (let i = rows.length - 1; i >= 0; i--) if (LAST[rows[i].id] < from) rows.splice(i, 1);
  // ---- steps that were skipped or shown: not assessed
  const SKIP = {
    1: { name: 'Get in', rows: ['iliac'], what: 'the way through the iliacs' }, 2: { name: 'Set the rotation', rows: ['rot'], what: 'the rotation' }, 3: { name: 'Round the arch', rows: ['nose'], what: 'the path round the arch' },
    4: { name: 'Cross the valve', rows: ['align', 'nose'], what: 'crossing, centring and the post check' }, 5: { name: 'Land the valve', rows: ['depthNcc', 'depthLcc'], what: 'the landing' }, 6: { name: 'Check at 80%', rows: ['stop80', 'wire', 'release'], what: 'the 80% check' },
    7: { name: 'Release', rows: ['depthNcc', 'depthLcc', 'align'], what: 'the release' }, 8: { name: 'Take the system out', rows: ['nose', 'wire', 'release'], what: 'the withdrawal' }, 9: { name: 'Check and close', rows: ['closure'], what: 'the closure' },
  };
  // ---- going back is not a miss, but a miss that was already there stays
  for (const id in (fl.sticky || {})) { const r = rows.find(q => q.id === id), st = fl.sticky[id]; if (r && r.pass) { r.pass = false; r.result = `${r.result} (earlier attempt: ${st.result})`; r.feedback = `${st.feedback} This was already a miss before you went back, so it stays on the sheet.`; r.major = !!st.major; r.kept = true; } }
  const wentBack = (fl.wentBack || []).map(q => ({ from: q.from, to: q.to, text: `Went back from step ${q.from} to step ${q.to} (${SKIP[q.to].name}). Going back is not a miss.` }));
  const collect = (o, verb) => Object.keys(o || {}).map(Number).filter(n => o[n]).sort((a, b) => a - b).map(n => ({ phase: n, name: SKIP[n].name, rows: SKIP[n].rows, text: `Step ${n} (${SKIP[n].name}) was ${verb}, so ${SKIP[n].what} was not assessed.` }));
  const skipped = collect(fl.skipped, 'skipped'), shown = collect(fl.shown, 'shown to you').filter(q => !(fl.skipped || {})[q.phase]);
  for (const sk of skipped) for (const id of sk.rows) { const r = rows.find(q => q.id === id); if (!r) continue; r.skipped = (r.skipped || []).concat(sk.phase); r.pass = false; r.result = 'Skipped by learner (step ' + r.skipped.join(', ') + ')'; }
  for (const sh of shown) for (const id of sh.rows) { const r = rows.find(q => q.id === id); if (!r || r.skipped || !r.pass) continue; r.shown = (r.shown || []).concat(sh.phase); }
  for (const r of rows) { if (r.skipped) r.feedback = skipped.filter(q => r.skipped.includes(q.phase)).map(q => q.text).join(' '); if (r.shown) { r.pass = false; r.feedback = shown.filter(q => r.shown.includes(q.phase)).map(q => q.text).join(' ') + ' Try it yourself next time.'; } }
  const passed = rows.filter(r => r.pass).length, majors = rows.filter(r => !r.pass && r.major).length, bits = [];
  if (fl.pvl) bits.push(`Leak: ${fl.pvl}. ${fl.coronary.charAt(0).toUpperCase() + fl.coronary.slice(1)}.`);
  if (fl.pacingEarly) bits.push('Pacing was started before the valve touched.');
  if (fl.pacingWrong) bits.push(sim.cfg.finalFast ? 'Rapid pacing was used outside the final release.' : 'Rapid pacing was used, and this valve does not need it.');
  if (fl.releasedUnpaced) bits.push('Released without the rapid pacing the case card asked for.');
  if (fl.releasedFast) bits.push('The wheel was turned too fast after 80%.');
  if (fl.recapAttempts) bits.push(`Re-sheathed ${fl.recapAttempts} time${fl.recapAttempts > 1 ? 's' : ''}${fl.resheathOverLimit ? ', more than the two the IFU allows' : ' (the IFU allows two)'}.`);
  if (fl.gapOpen) bits.push('The gap at the nosecone was not closed after the re-sheath.');
  if (from > 1) bits.unshift(`Started at step ${from}, so the steps before it are not scored.`);
  if (skipped.length) bits.unshift(`Skipped by learner: step${skipped.length > 1 ? 's' : ''} ${skipped.map(q => q.phase).join(', ')}.`);
  if (shown.length) bits.unshift(`Shown to you: step${shown.length > 1 ? 's' : ''} ${shown.map(q => q.phase).join(', ')}.`);
  const overall = (majors ? 'MAJOR miss. ' : '') + `${passed} of ${rows.length} passed. ` + (passed === rows.length ? 'A clean case. ' : '') + bits.join(' ');
  return { rows, passed, total: rows.length, majors, overall, skipped, shown, wentBack };
}
