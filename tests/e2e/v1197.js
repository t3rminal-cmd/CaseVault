// v1.197: the Narrative Helper in its own floating window: it opens over the page you are on,
// keeps writing while you go to other pages, minimizes to a bar that says when it is done, moves,
// and keeps your text when closed. The button says Begin. The AI engine on 127.0.0.1:11434 is
// faked (a slow answer). All data is made up (Doe / Roe / Poe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs, ids } = await boot(1440, 950);
  const ANSWER = 'On March 14, 2026, at 1400 hours, I met CS-1 at a location in Example City. I searched CS-1 and found no contraband or money.';
  let release = null;
  await p.route('http://127.0.0.1:11434/**', async (route) => {
    const r = route.request();
    if (/\/api\/tags/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B', family: 'qwen2' } }] }) });
    if (!/\/api\/chat/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = JSON.parse(r.postData() || '{}');
    const sys = body.messages[0].content; const last = body.messages[body.messages.length - 1].content;
    if (/You check a law-enforcement report/.test(sys)) return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${JSON.stringify({ message: { content: last.split('\nTEXT\n').pop() }, done: false })}\n${JSON.stringify({ done: true })}\n` });
    await new Promise((res) => { release = res; }); // the answer waits until the test lets it go
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${JSON.stringify({ message: { content: ANSWER }, done: false })}\n${JSON.stringify({ done: true })}\n` });
  });
  await p.evaluate(async () => { await CVChecks.Engine.refresh(); });

  // 1. The tile opens the window over the home page; the button says Begin.
  await p.click('.quick-actions .qa-tile:has-text("Narrative Helper")');
  await p.waitForSelector('#nh-float:not([hidden]) .nh-page'); await p.click('.nh-tab[data-view="edit"]'); // v1.200: its own tab
  const first = await p.evaluate(() => ({ hash: location.hash, home: !!document.querySelector('#main .quick-actions'), go: document.querySelector('.nh-go').textContent.trim(), title: document.querySelector('#nh-float .chat-float-title').textContent.trim() }));
  ok(first.home && !/narrative/.test(first.hash), `over the home page: ${first.hash}`);
  ok(first.go === 'Begin', `the button says Begin: ${first.go}`);
  ok(first.title === 'Narrative Helper', 'the window has its name on the title bar');
  const modes = await p.$$eval('.nh-mode', (x) => x.map((m) => m.textContent.trim()));
  ok(modes.includes('Polish'), 'Polish is still a mode');

  // 2. Begin, then go to a case while it writes; minimize: the bar says it is writing, then Done.
  await p.fill('.nh-src', 'Met CS-1 at 1400 hrs in Example City. Searched CS-1, nothing found.');
  await p.click('.nh-go');
  await p.waitForFunction(() => document.querySelector('#nh-float').classList.contains('nh-busy'));
  await p.click('.nh-win-min');
  await p.evaluate((id) => { location.hash = `#/case/${encodeURIComponent(id)}`; }, ids.c);
  await p.waitForSelector('.case-head, .case-tabs', { timeout: 15000 });
  const mid = await p.evaluate(() => ({ min: document.querySelector('#nh-float').classList.contains('min'), note: document.querySelector('.nh-win-note').textContent, page: location.hash }));
  ok(mid.min && mid.note === 'Writing…' && /#\/case\//.test(mid.page), `a case open while it writes, minimized: ${JSON.stringify(mid)}`);
  for (let i = 0; i < 50 && !release; i++) await p.waitForTimeout(100);
  release();
  await p.waitForFunction(() => document.querySelector('.nh-win-note').textContent === 'Done', null, { timeout: 15000 });
  ok(true, 'the bar says Done');
  await p.click('#nh-float .nh-win-head .chat-float-title');
  const done = await p.evaluate(() => ({ min: document.querySelector('#nh-float').classList.contains('min'), out: document.querySelector('.nh-out').value, kept: CVNarrativeHelper._state.out }));
  ok(!done.min && done.out === done.kept && /I met CS-1/.test(done.out), `a click on the bar opens it, with the result: ${done.out.slice(0, 50)}…`);

  // 3. Moved by the title bar.
  const before = await p.evaluate(() => document.querySelector('#nh-float').getBoundingClientRect().left);
  const hb = await p.$('#nh-float .nh-win-head');
  const box = await hb.boundingBox();
  await p.mouse.move(box.x + 200, box.y + 10); await p.mouse.down(); await p.mouse.move(box.x + 320, box.y + 60, { steps: 5 }); await p.mouse.up();
  const after = await p.evaluate(() => document.querySelector('#nh-float').getBoundingClientRect().left);
  ok(Math.abs(after - (before + 120)) < 6, `moved: ${Math.round(before)} → ${Math.round(after)}`);

  // 4. Closed, then opened from the menu's tile again: the text is still there.
  await p.click('.nh-win-close');
  ok(await p.evaluate(() => document.querySelector('#nh-float').hidden), 'Close hides it');
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.quick-actions');
  await p.click('.quick-actions .qa-tile:has-text("Narrative Helper")');
  await p.waitForSelector('#nh-float:not([hidden])');
  ok(/I met CS-1/.test(await p.inputValue('.nh-out')) && /Met CS-1/.test(await p.inputValue('.nh-src')), 'opened again: both sides kept');

  // 5. An old #/narrative link opens the window too.
  await p.click('.nh-win-close');
  await p.evaluate(() => { location.hash = '#/narrative'; });
  await p.waitForSelector('#nh-float:not([hidden])');
  ok(await p.evaluate(() => location.hash === '#/'), '#/narrative opens the window over the home page');

  // 6. The vault closed (the SSD pulled): the window and its text are gone.
  await p.evaluate(() => CVNarrativeHelper.reset());
  ok(await p.evaluate(() => !document.querySelector('#nh-float') && !CVNarrativeHelper._state.src), 'reset: the window and the text are gone');

  ok(!errs.length, `no page errors: ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
