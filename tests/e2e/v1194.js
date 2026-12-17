// v1.194: the Narrative Helper keeps the length. Raw notes on the left come out on the right as
// readable paragraphs in time order with every fact; when the AI answers too short, it is asked once
// more for all of it; the context window grows with the text. The AI engine on 127.0.0.1:11434 is
// faked. All data is made up (Doe / Roe / Poe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs } = await boot(1440, 950);
  const asked = [];
  const NOTES = [
    '03/14/2026 1400 hrs met CS-1 at a predetermined location in Example City',
    'searched CS-1 no contraband no money found',
    'gave CS-1 $200 recorded funds serials photocopied',
    '1445 hrs CS-1 walked to 100 Example Street Apt 2 knocked on door',
    'John Roe answered door, CS-1 went inside about 5 minutes',
    'CS-1 came out walked straight back to me kept in sight the whole time',
    'CS-1 handed me 3.5 grams of cocaine in a plastic bag',
    'searched CS-1 again no contraband no money found',
    'field-tested the cocaine positive, placed in evidence as exhibit 1',
  ].join('\n');
  const SHORT = 'On March 14, 2026, CS-1 bought cocaine from John Roe.';
  const FULL = 'On March 14, 2026, at 1400 hours, I met CS-1 at a predetermined location in Example City. I searched CS-1 and found no contraband or money. I gave CS-1 $200 in recorded funds, whose serial numbers I had photocopied.\n\nAt 1445 hours, CS-1 walked to 100 Example Street, Apartment 2, and knocked on the door. John Roe answered the door, and CS-1 went inside for about five minutes. CS-1 came out and walked straight back to me. I kept CS-1 in my sight the whole time.\n\nCS-1 handed me 3.5 grams of cocaine in a plastic bag. I searched CS-1 again and found no contraband or money. I field-tested the cocaine, which tested positive, and placed it into evidence as Exhibit 1.';
  await p.route('http://127.0.0.1:11434/**', async (route) => {
    const r = route.request();
    if (/\/api\/tags/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B', family: 'qwen2' } }] }) });
    if (!/\/api\/chat/.test(r.url())) return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    const body = JSON.parse(r.postData() || '{}');
    asked.push(body);
    const sys = body.messages[0].content; const last = body.messages[body.messages.length - 1].content;
    let answer;
    if (/You check a law-enforcement report/.test(sys)) answer = last.split('\nTEXT\n').pop();
    else if (/^That is too short/.test(last)) answer = FULL;
    else answer = SHORT;
    const lines = [JSON.stringify({ message: { content: answer.slice(0, 30) }, done: false }), JSON.stringify({ message: { content: answer.slice(30) }, done: false }), JSON.stringify({ done: true })];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: `${lines.join('\n')}\n` });
  });
  await p.evaluate(async () => { await Vault.createCase({ number: 'EX-1940', subject: 'John Roe' }); await CVChecks.Engine.refresh(); });
  await p.evaluate(() => { location.hash = '#/x'; location.hash = '#/narrative'; });
  await p.waitForSelector('.nh-page', { timeout: 15000 }); await p.click('.nh-tab[data-view="edit"]'); // v1.200: its own tab

  // 1. Polish asks for readable paragraphs in time order, every fact, and not shorter.
  await p.click('.nh-mode[data-mode="polish"]');
  ok(/paragraph form, in chronological order/.test(await p.inputValue('.nh-prompt')) && /Do not summarize or shorten/.test(await p.inputValue('.nh-prompt')), 'Polish: paragraphs in chronological order, not summarized');
  await p.fill('.nh-src', NOTES);
  await p.click('.nh-go');
  await p.waitForFunction(() => /^Done\./.test(document.querySelector('.nh-status').textContent), null, { timeout: 20000 });
  const first = asked.find((x) => x.messages.length === 2 && /INSTRUCTION\n/.test(x.messages[1].content));
  ok(!!first && /readable paragraphs of full sentences/.test(first.messages[0].content) && /LENGTH: TEXT is \d+ words\. Write about \d+ words and never fewer than \d+/.test(first.messages[0].content), 'the AI is told the length and to write paragraphs');
  ok(first && first.options.num_ctx >= 4096, `the context window: ${first && first.options.num_ctx}`);

  // 2. It came back too short: asked once more, and the full one is used.
  const again = asked.filter((x) => /^That is too short/.test(x.messages[x.messages.length - 1].content));
  ok(again.length === 1 && again[0].messages[2].role === 'assistant' && again[0].messages[2].content === SHORT, `asked once more for all of it (${again.length})`);
  const out = await p.inputValue('.nh-out');
  ok(out === FULL, `the full version, in paragraphs: ${out.slice(0, 80)}…`);
  ok(out.split(/\n\n/).length === 3, 'three paragraphs');
  const under = await p.evaluate(() => ({ dropped: (document.querySelector('.nh-dropped') || {}).textContent || '', len: document.querySelector('.nh-right .nh-count').textContent }));
  ok(!under.dropped, `nothing left out: ${under.dropped.slice(0, 100)}`);
  ok(/→ \d+ words/.test(under.len), `the length: ${under.len}`);

  // 3. A long text gets a bigger context window.
  const long = Array.from({ length: 160 }, (_, i) => `At ${1000 + i} hours John Roe walked from 100 Example Street to the store and back again.`).join(' ');
  await p.fill('.nh-src', long);
  await p.click('.nh-go');
  for (let i = 0; i < 100 && !asked.some((x) => x.messages[1].content.includes('At 1159 hours')); i++) await p.waitForTimeout(100);
  await p.waitForFunction(() => /^Done\./.test(document.querySelector('.nh-status').textContent), null, { timeout: 20000 });
  const big = asked.filter((x) => x.messages.length === 2 && x.messages[1].content.includes('At 1159 hours')).pop();
  ok(big && big.options.num_ctx > 4096 && big.options.num_ctx <= 16384, `a long text gets a bigger window: ${big && big.options.num_ctx}`);

  ok(!errs.length, `no page errors: ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
