// v1.186: Summaries (one home page tile: Week or Year) and the Narrative Helper (write and polish a
// narrative with the AI without opening a case; save it to a case's Reports). The AI engine on
// 127.0.0.1:11434 is faked. All data is made up (Doe / Roe / Poe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs } = await boot(1440, 950);
  const asked = [];
  const NOTES = 'On 03/14/2026 at 1430 hours SA Doe bought 3.5 grams of cocaine from John Roe for $200 at 100 Example Street.';
  await p.route('http://127.0.0.1:11434/**', async (route) => {
    const r = route.request();
    if (/\/api\/tags/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B', family: 'qwen2' } }] }) });
    if (!/\/api\/chat/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = JSON.parse(r.postData() || '{}');
    asked.push(body);
    const sys = body.messages[0].content; const user = body.messages[body.messages.length - 1].content;
    let answer;
    if (/You check a law-enforcement report/.test(sys)) answer = user.split('\nTEXT\n').pop().replace(/Rick Poe/g, '[CONFIRM: who drove]');
    else if (/Make this more concise/.test(user)) answer = 'SA Doe bought cocaine from John Roe.';
    else answer = 'On March 14, 2026, at 2:30 p.m., I, SA Doe, bought 3.5 grams of cocaine from John Roe for $200 at 100 Example Street. Rick Poe drove John Roe away.';
    const lines = [JSON.stringify({ message: { content: answer }, done: false }), JSON.stringify({ done: true })];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${lines.join('\n')}\n` });
  });
  const id = await p.evaluate(async () => {
    const x = await Vault.createCase({ number: 'EX-1861', subject: 'John Roe' });
    await Vault.saveDraft(x.id, 'old-narrative', { title: 'Old Narrative', type: 'other' }, 'John Roe was seen at 100 Example Street.');
    await CVChecks.Engine.refresh();
    return x.id;
  });

  // 1. Summaries: one tile, Week or Year.
  await p.evaluate(() => { location.hash = '#/x'; location.hash = '#/'; }); await p.waitForSelector('.quick-actions'); await p.waitForTimeout(400);
  const tiles = await p.$$eval('.quick-actions .qa-tile', (x) => x.map((t) => t.textContent.trim()));
  ok(tiles.includes('Summaries') && tiles.includes('Narrative Helper') && !tiles.includes('Year Summary') && !tiles.includes('Weekly Summary'), `the tiles: ${tiles.join(', ')}`);
  const row = await p.$$eval('.quick-actions .qa-tile', (x) => new Set(x.map((t) => Math.round(t.getBoundingClientRect().top))).size);
  ok(row === 1, `the tiles still sit on one row (${row})`);
  await p.click('.quick-actions .qa-tile:has-text("Summaries")');
  await p.waitForSelector('#dialog[open] .sum-choice');
  const opts = await p.$$eval('#dialog[open] .sum-opt .sum-opt-label', (x) => x.map((e) => e.textContent));
  ok(opts.join() === 'Week,Year', `Week or Year: ${opts}`);
  await p.click('#dialog[open] .sum-opt:has-text("Week")');
  await p.waitForSelector('#dialog[open] .wk-view', { timeout: 10000 });
  ok(true, 'Week opens the Weekly Summary');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('.quick-actions .qa-tile:has-text("Summaries")'); await p.click('#dialog[open] .sum-opt:has-text("Year")');
  await p.waitForSelector('#dialog[open] .year-summary', { timeout: 10000 });
  ok(true, 'Year opens the Year Summary');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // 2. The Narrative Helper tile opens it (v1.193: its layout is tested in v1193.js; v1.197: in its
  // own window, over the page you were on).
  await p.click('.quick-actions .qa-tile:has-text("Narrative Helper")');
  await p.waitForSelector('#nh-float:not([hidden]) .nh-page', { timeout: 15000 }); await p.click('.nh-tab[data-view="edit"]'); // v1.200: its own tab
  ok(!/#\/narrative/.test(await p.evaluate(() => location.hash)), 'in its own window, over the page you were on');
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
