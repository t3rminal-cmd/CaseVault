// v1.193: the Narrative Helper side by side: the prompt and modes at the top, your text (one or
// several pieces) on the left, the polished version on the right, with what it left out, what it
// added ([CONFIRM: …]) and a warrant's elements under it; Back, Use as Your Text, Save to a Case.
// The AI engine on 127.0.0.1:11434 is faked. All data is made up (Doe / Roe / Poe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs } = await boot(1440, 950);
  const asked = [];
  const PIECE1 = 'On 03/14/2026 at 1430 hours, I met with CS-1 at a predetermined location. I searched CS-1 and found no contraband or money. I gave CS-1 $200 in recorded funds. I then got in my car and drove to the area and parked.';
  const PIECE2 = 'At about 1445 hours, CS-1 walked to 100 Example Street, Apartment 2, and knocked. John Roe answered and sold CS-1 3.5 grams of cocaine for the $200. CS-1 was in my sight the whole time. I field-tested the cocaine, which tested positive.';
  await p.route('http://127.0.0.1:11434/**', async (route) => {
    const r = route.request();
    if (/\/api\/tags/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B', family: 'qwen2' } }] }) });
    if (!/\/api\/chat/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = JSON.parse(r.postData() || '{}');
    asked.push(body);
    const sys = body.messages[0].content; const user = body.messages[body.messages.length - 1].content;
    let answer;
    if (/You check a law-enforcement report/.test(sys)) answer = user.split('\nTEXT\n').pop().replace(/Rick Poe/g, '[CONFIRM: who else was there]');
    else if (/Fix spelling/.test(body.messages[1].content)) answer = 'On March 14, 2026, at 1430 hours, I met CS-1.';
    else answer = '1. On March 14, 2026, at 1430 hours, your affiant searched CS-1, found no contraband or money, and gave CS-1 $200 in recorded funds.\n2. At about 1445 hours, CS-1 went to 100 Example Street, Apartment 2, where John Roe sold CS-1 cocaine for the $200, in your affiant\'s sight. Rick Poe was present. The cocaine field-tested positive.';
    const lines = [JSON.stringify({ message: { content: answer.slice(0, 40) }, done: false }), JSON.stringify({ message: { content: answer.slice(40) }, done: false }), JSON.stringify({ done: true })];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${lines.join('\n')}\n` });
  });
  const id = await p.evaluate(async () => { const x = await Vault.createCase({ number: 'EX-1930', subject: 'John Roe' }); await CVChecks.Engine.refresh(); return x.id; });

  await p.evaluate(() => { location.hash = '#/x'; location.hash = '#/narrative'; });
  await p.waitForSelector('.nh-page', { timeout: 15000 }); await p.click('.nh-tab[data-view="edit"]'); // v1.200: its own tab

  // 1. The layout: the prompt on top, your text left, polished right.
  const lay = await p.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const pr = r('.nh-prompt'); const l = r('.nh-src'); const o = r('.nh-out');
    return { promptAbove: pr.bottom < l.top && pr.bottom < o.top, sideBySide: Math.abs(l.top - o.top) < 4 && l.right <= o.left, widths: [Math.round(l.width), Math.round(o.width)],
      modes: [...document.querySelectorAll('.nh-mode')].map((x) => x.textContent) };
  });
  ok(lay.promptAbove && lay.sideBySide && Math.abs(lay.widths[0] - lay.widths[1]) < 4, `the prompt on top, your text and the polished version side by side: ${JSON.stringify(lay.widths)}`);
  ok(['Polish', 'Combine Into One', 'Affidavit: Cut the Fat, Keep the PC', 'Write From Notes', 'Tighten', 'Grammar Only'].every((m) => lay.modes.includes(m)), `the modes: ${lay.modes.join(' | ')}`);

  // 2. Two pieces, Affidavit mode, for a residence search warrant.
  await p.fill('.nh-src', `${PIECE1}\n---\n${PIECE2}`);
  ok(/in 2 pieces/.test(await p.textContent('.nh-left .nh-count')), `two pieces counted: ${await p.textContent('.nh-left .nh-count')}`);
  await p.click('.nh-mode[data-mode="affidavit"]');
  ok(/probable cause/.test(await p.inputValue('.nh-prompt')) && await p.getAttribute('.nh-mode[data-mode="affidavit"]', 'aria-pressed') === 'true', 'the mode fills the prompt');
  await p.selectOption('.nh-kind', 'residence');
  await p.click('.nh-go');
  await p.waitForFunction(() => /^Done\./.test(document.querySelector('.nh-status').textContent), null, { timeout: 20000 });
  const req = asked.find((x) => /INSTRUCTION\n/.test(x.messages[1].content) && /PIECE 1/.test(x.messages[1].content));
  ok(!!req && /PIECE 1\nOn 03\/14\/2026/.test(req.messages[1].content) && /PIECE 2\nAt about 1445/.test(req.messages[1].content) && /2 pieces/.test(req.messages[0].content), 'the pieces go to the AI, to make into one');
  ok(/KEEP every fact that supports probable cause/.test(req.messages[0].content) && /CUT: repetition/.test(req.messages[0].content) && /Search Warrant: Residence/.test(req.messages[0].content), 'with what probable cause needs, and what to cut');
  const out = await p.inputValue('.nh-out');
  ok(/^1\. On March 14, 2026/.test(out) && /\[CONFIRM: who else was there\] was present/.test(out) && !/Rick Poe/.test(out), `the polished version, a name your text doesn't have marked: ${out.slice(0, 80)}`);
  const under = await p.evaluate(() => ({ dropped: (document.querySelector('.nh-dropped') || {}).textContent || '', confirm: (document.querySelector('.nh-confirm') || {}).textContent || '', checks: document.querySelector('.nh-checks').textContent, len: document.querySelector('.nh-right .nh-count').textContent }));
  ok(/3\.5 grams/.test(under.dropped), `what it left out is listed: ${under.dropped.slice(0, 120)}`);
  ok(/who else was there/.test(under.confirm), `what it added is listed: ${under.confirm.slice(0, 90)}`);
  ok(/Search Warrant: Residence/.test(under.checks) && /✓/.test(under.checks), `the warrant's parts: ${under.checks.slice(0, 140)}`);
  ok(/→ \d+ words, \d+% shorter/.test(under.len), `how much shorter: ${under.len}`);
  const tops = await p.evaluate(() => [document.querySelector('.nh-src').getBoundingClientRect().top, document.querySelector('.nh-out').getBoundingClientRect().top].map(Math.round));
  ok(Math.abs(tops[0] - tops[1]) < 3, `the two boxes line up: ${tops}`);
  await p.screenshot({ path: `${process.env.SP || '.'}/nh193.png` }).catch(() => {});

  // 3. Another pass, then Back.
  await p.click('.nh-again');
  ok((await p.inputValue('.nh-src')) === out, 'Use as Your Text puts it on the left');
  await p.click('.nh-mode[data-mode="grammar"]');
  await p.click('.nh-go');
  await p.waitForFunction(() => /^Done\./.test(document.querySelector('.nh-status').textContent) && /I met CS-1\.$/.test(document.querySelector('.nh-out').value), null, { timeout: 20000 });
  await p.click('.nh-back');
  ok((await p.inputValue('.nh-out')) === out, 'Back puts the version before it back');

  // 4. Kept while the app is open; saved to a case.
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.quick-actions');
  await p.evaluate(() => { location.hash = '#/narrative'; }); await p.waitForSelector('.nh-page');
  ok((await p.inputValue('.nh-out')) === out && (await p.inputValue('.nh-src')) === out, 'both sides are still there after going home and back');
  await p.click('.nh-save');
  await p.waitForSelector('#dialog[open] .nh-save-form');
  await p.selectOption('#dialog[open] select[aria-label="Case"]', id);
  await p.fill('#dialog[open] input[aria-label="Report title"]', 'PC Affidavit');
  await p.click('#dialog[open] button:has-text("Save")');
  await p.waitForTimeout(800);
  const saved = await p.evaluate(async (i) => Promise.all((await Vault.listDrafts(i)).map(async (d) => [d.title, d.type, (await Vault.readDraft(i, d.slug)).body])), id);
  ok(saved.some(([t, type, body]) => t === 'PC Affidavit' && type === 'affidavit' && body === out), `saved in the case's Reports as an affidavit: ${JSON.stringify(saved.map(([t, ty]) => [t, ty]))}`);
  const local = await p.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
  ok(!/Example Street|John Roe|CS-1/.test(local), 'no narrative text in the browser\'s storage');
  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
