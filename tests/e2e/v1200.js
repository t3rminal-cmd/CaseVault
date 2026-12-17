// v1.200: Narrative Helper: Summarize a Report and Combine Reports: the boxes, the report's number and
// writer, one summary in time order with its sources, a disagreement to settle, what was cut and
// Put Back, Write Like with an example from Other Files, Save to a Case. The AI engine on
// 127.0.0.1:11434 is faked. All data is made up (Doe / Roe / Poe, Example City).
const fs = require('fs');
const boot = require('./boot.js');
const R = require('../../js/drafts/report-summary.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);
const SP = `${process.env.SP || '.'}/v1200`;

const REP = [
  'Report No: 24-0101\nPrepared by: TFO Sam Example\n\nOn March 4, 2026, at 1415 hours, I searched CS-1 and found no contraband. I drove to the area and parked. On March 4, 2026, at 1430 hours, John Roe sold CS-1 3.5 grams of suspect cocaine for $200 at 100 Example Street. The suspect cocaine was inventoried as Exhibit 1. Agents then ate lunch together.',
  'Report No: 24-0102\n\nOn 03/04/2026 at 2:45 p.m., John Roe sold CS-1 3.5 grams of suspect cocaine for $200 at 100 Example Street. I left the area.',
  'Report No: 24-0103\nPrepared by: Det. Pat Poe\n\nOn March 2, 2026, Example Wireless provided records for telephone 312-555-0147. On March 9, 2026, Detective Poe obtained a search warrant for 100 Example Street.'];

(async () => {
  fs.mkdirSync(SP, { recursive: true });
  const { b, p, errs } = await boot(1440, 950);
  const asked = []; let spoil = false;
  await p.route('http://127.0.0.1:11434/**', async (route) => {
    const r = route.request();
    if (/\/api\/tags/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B', family: 'qwen2' } }] }) });
    if (!/\/api\/chat/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = JSON.parse(r.postData() || '{}'); asked.push(body);
    const user = body.messages[1].content;
    if (body.format) {
      const part = user.split(/\n?(?:REPORT|THE PART THEY COME FROM)\n/).pop();
      const actions = R.sentences(part).filter((s) => !/^Report No|^Prepared|lunch/.test(s)).map((s) => {
        const bare = s.replace(/^On (?:March \d+, 2026|[\d/]+)(?: ?,? at [\d: ]+(?:hours|p\.m\.))?, /, '');
        return { quote: s, date: R.isoDate(s), time: R.timesIn(s)[0] || '', actor: (/^(I|John Roe|Example Wireless|Detective Poe)\b/.exec(bare) || [])[1] || 'unknown', action: bare, kind: /parked|left the area/.test(s) ? 'routine' : 'key' };
      });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: { content: JSON.stringify({ actions }) } }) });
    }
    let answer = [...user.matchAll(/^\d+\. DATE: (.*?) \| WHO: (.*?) \| DID: (.*?)(?: \| SOURCE: (.*))?$/gm)]
      .map((m) => `On ${m[1]}, ${/CONFIRM: who/.test(m[2]) ? m[3].replace(/\.$/, ` by ${m[2]}.`) : m[3]}`.replace(/\.$/, m[4] ? ` (${m[4]}).` : '.')).join('\n\n');
    if (spoil) answer = answer.replace(/3\.5 grams/g, '35 grams');
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${JSON.stringify({ message: { content: answer }, done: false })}\n${JSON.stringify({ done: true })}\n` });
  });
  const id = await p.evaluate(async () => {
    await Vault.updateSettings({ affiant: { name: 'Alex Sample', title: 'TFO' } });
    await Vault.addShared('other', '', new File([CVDocx.buildDocx('# SEARCH WARRANT\n\nOn a date in May, Suspect Max Hidden posted a video and stated that the item was for sale, and the investigator reviewed the account, observed the video and identified the suspect.', { title: 'x' })], 'Snapchat example.docx'));
    const x = await Vault.createCase({ number: 'EX-2000', subject: 'John Roe' }); await CVChecks.Engine.refresh(); return x.id; });
  const done = () => p.waitForFunction(() => /^Done\./.test(document.querySelector('.nh-status').textContent), null, { timeout: 20000 });
  await p.evaluate(() => { location.hash = '#/x'; location.hash = '#/narrative'; });
  await p.waitForSelector('.nh-summary .nh-rep-text', { timeout: 15000 });

  // 1. The tabs; one report.
  ok((await p.$$eval('.nh-tab', (x) => x.map((e) => e.textContent))).join() === 'Summarize a Report,Combine Reports,Edit Text' && (await p.$$('.nh-rep-text')).length === 1, 'three tabs; Summarize a Report is first, with one box');
  await p.fill('.nh-rep-text', REP[0]);
  ok((await p.inputValue('[aria-label="Report Number, report 1"]')) === '24-0101' && (await p.inputValue('[aria-label="Written By, report 1"]')) === 'TFO Sam Example', 'the report\'s number and writer are filled in');
  await p.click('.nh-go'); await done();
  const one = await p.inputValue('.nh-out');
  ok(/TFO Sam Example searched CS-1/.test(one) && !/\bI\b/.test(one) && !/parked|lunch/.test(one) && !/24-0101/.test(one), `one report: third person, routine steps out, no source: ${one.replace(/\n+/g, ' / ')}`);
  ok(/Exhibit 1 by \[CONFIRM: who\]/.test(one) && /does not say who did it/.test(await p.textContent('.nh-confirm')), 'nobody named in the report: marked, not guessed');

  // 2. Combine: three boxes, the first one kept.
  await p.click('.nh-tab[data-view="many"]');
  ok((await p.$$('.nh-rep-text')).length === 3 && /^Report No: 24-0101/.test(await p.inputValue('.nh-rep-text')), 'three boxes; the first report is still there');
  await p.fill('[aria-label="Report 2"]', REP[1]); await p.fill('[aria-label="Report 3"]', REP[2]);
  ok((await p.inputValue('[aria-label="Written By, report 2"]')) === 'TFO Sample', 'written as "I" with no name: you, from My Profile');
  await p.waitForFunction(() => [...document.querySelectorAll('.nh-like option')].some((o) => /Snapchat/.test(o.textContent)));
  await p.selectOption('.nh-like', { label: 'Snapchat example' });
  asked.length = 0;
  await p.click('.nh-go'); await done();
  const many = await p.inputValue('.nh-out');
  ok(many.indexOf('March 2, 2026') === 3 && many.indexOf('March 2,') < many.indexOf('March 4,') && many.indexOf('March 4,') < many.indexOf('March 9,'), `one summary in time order: ${many.replace(/\n+/g, ' / ')}`);
  ok(/\(Report 24-0103\)/.test(many) && /Example Wireless provided records/.test(many), 'with the report each part comes from');
  const style = asked.filter((x) => !x.format)[0].messages[0].content;
  ok(/WRITE LIKE THIS EXAMPLE/.test(style) && /posted a video/.test(style) && !/Hidden/.test(style) && !asked.some((x) => /Hidden/.test(JSON.stringify(x))), 'the example gives its tone, without its names');
  ok(asked.every((x) => x.options.num_ctx === 4096), 'the AI keeps its normal size for the graphics card');

  // 3. The two reports give another time: both shown; a choice settles it without reading again.
  ok(/2:30 p\.m\./.test(await p.textContent('.nh-clash')) && /2:45 p\.m\./.test(await p.textContent('.nh-clash')), `the reports disagree: ${(await p.textContent('.nh-clash-row')).slice(0, 220)}`);
  ok(/\[CONFIRM: 2:45 p\.m\. in Report 24-0102, 2:30 p\.m\. in Report 24-0101\]/.test(many), 'marked in the text too until it is settled');
  await p.locator('.nh-clash').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${SP}/combine.png` });
  await p.click('.nh-clash [data-pick="a"]'); asked.length = 0;
  await p.click('.nh-go'); await done();
  const settled = await p.inputValue('.nh-out');
  ok(!asked.some((x) => x.format) && (settled.match(/sold CS-1/g) || []).length === 1 && /2:30 p\.m\./.test(settled) && !/2:45/.test(settled), 'settled: told once, and only written again');

  // 4. What was cut, and Put Back.
  const cut = await p.$$eval('.nh-cut li', (x) => x.map((e) => e.textContent));
  ok(cut.length >= 3 && cut.some((t) => /parked/.test(t)) && cut.some((t) => /lunch/.test(t)), `what was cut: ${cut.length}`);
  if (!(await p.$('.nh-cut[open]'))) await p.click('.nh-cut summary');
  await p.click('.nh-cut li:has-text("parked") .nh-putback');
  const back = await p.inputValue('.nh-out');
  const para = back.split(/\n\n/).find((x) => /parked/.test(x));
  ok(/TFO Sam Example drove to the area and parked/.test(back) && /March 4/.test(para) && !(await p.$$eval('.nh-cut li', (x) => x.some((e) => /parked/.test(e.textContent)))), `put back at its date: ${para}`);

  // 5. An AI that changes a weight: the checked list is used, and it says so.
  spoil = true;
  await p.evaluate(() => { document.querySelector('.nh-status').textContent = ''; });
  await p.click('.nh-go'); await done(); spoil = false;
  ok(/3\.5 grams/.test(await p.inputValue('.nh-out')) && !/35 grams/.test(await p.inputValue('.nh-out')) && /written plainly/.test(await p.textContent('.nh-status')), `a changed weight never gets through: ${await p.textContent('.nh-status')}`);

  // 6. Saved as a case summary; nothing in the browser's storage; Edit Text is as it was.
  await p.click('.nh-save'); await p.waitForSelector('#dialog[open] .nh-save-form');
  await p.selectOption('#dialog[open] select[aria-label="Case"]', id);
  await p.click('#dialog[open] button:has-text("Save")'); await p.waitForTimeout(800);
  const saved = await p.evaluate(async (i) => (await Vault.listDrafts(i)).map((d) => [d.title, d.type].join()), id);
  ok(saved.includes('Combined Summary,summary'), `saved: ${saved}`);
  ok(!/Example Street|John Roe|CS-1/.test(await p.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }))), 'no report text in the browser\'s storage');
  await p.click('.nh-tab[data-view="edit"]');
  ok(!!(await p.$('.nh-src')) && (await p.inputValue('.nh-out')) === '', 'Edit Text has its own text');
  await p.click('.nh-tab[data-view="many"]');
  for (const w of [1440, 800]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(300);
    ok(await p.evaluate(() => { const x = document.querySelector('.nh-win-body'); return x.scrollWidth <= x.clientWidth + 1; }), `fits at ${w}`);
    await p.screenshot({ path: `${SP}/w${w}.png` });
  }
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
