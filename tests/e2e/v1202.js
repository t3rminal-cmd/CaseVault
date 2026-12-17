// v1.202: Move or Close Cases: tick several cases on a Mission's page or in General Files, move them to
// General Files, a Mission or a new one, and close the rest with the Mission; Select Cases moves the
// same way. All data is made up (Doe / Roe / Poe, Example City).
const fs = require('fs');
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);
const SP = `${process.env.SP || '.'}/v1202`;

(async () => {
  fs.mkdirSync(SP, { recursive: true });
  const { b, p, errs } = await boot(1366, 900);
  const id = await p.evaluate(async () => {
    const a = await Vault.createOperation({ number: 'OP-801', name: 'Example One', status: 'Open' });
    await Vault.createOperation({ number: 'OP-802', name: 'Example Two', status: 'Open' });
    for (const [n, s, m] of [['EX-801', 'Jane Roe', 1], ['EX-802', 'John Doe', 1], ['EX-803', 'Rick Poe', 1], ['EX-804', 'Mary Doe', 1], ['EX-805', 'Jim Roe', 1], ['EX-811', 'Ann Poe', 0], ['EX-812', 'Bob Doe', 0], ['EX-813', 'Cy Roe', 0]]) {
      const c = await Vault.createCase({ number: n, subject: s });
      await Vault.addFile(c.id, new File([n], 'note.txt'));
      if (m) await Vault.assignCase(c.id, a.id);
    }
    return a.id;
  });
  // where each case is, its status, and whether its file is still there
  const at = () => p.evaluate(async () => {
    const out = {};
    for (const e of Vault.data.cases.filter((x) => /^EX-8/.test(x.number))) {
      const c = await Vault.getCase(e.id); const op = Vault.getOperation(c.operationId);
      out[e.number] = `${op ? op.number : 'GF'} ${c.status}${(await Vault.listFiles(e.id)).length === 1 ? '' : ' FILE LOST'}${(e.operationId || '') === (c.operationId || '') ? '' : ' INDEX'}`;
    }
    return out;
  });
  const tick = (nums) => p.evaluate((list) => { for (const r of document.querySelectorAll('#dialog .bulk-row')) if (list.includes(r.querySelector('strong').textContent)) r.querySelector('input').click(); }, nums);
  const okBtn = '#dialog[open] .mv-dialog button[type=submit]';
  const gone = () => p.waitForFunction(() => !document.querySelector('#dialog[open]'));
  const page = async () => { await p.evaluate((i) => { location.hash = '#/'; location.hash = `#/operation/${i}`; }, id); await p.waitForSelector('.op-move-btn'); };

  // 1. Two cases to General Files.
  await page(); await p.click('.op-move-btn'); await p.waitForSelector('#dialog[open] .mv-dialog');
  ok((await p.$$('#dialog .bulk-row')).length === 5 && await p.isDisabled(okBtn), 'the Mission\'s five open cases, and nothing to press yet');
  await tick(['EX-801', 'EX-802']);
  ok(await p.isDisabled(okBtn), 'it needs a place to go');
  await p.selectOption('#dialog .mv-dest select', '');
  ok((await p.textContent(okBtn)).trim() === 'Move 2 Cases', `button: ${(await p.textContent(okBtn)).trim()}`);
  await p.locator('#dialog').screenshot({ path: `${SP}/mission.png` });
  await p.click(okBtn);
  await p.waitForFunction(() => document.querySelectorAll('.op-cases-table tbody tr').length === 3);
  let w = await at();
  ok(w['EX-801'] === 'GF Open' && w['EX-802'] === 'GF Open' && w['EX-803'] === 'OP-801 Open', `two in General Files: ${JSON.stringify(w)}`);

  // 2. Cancel on New Mission leaves everything where it was.
  await p.click('.op-move-btn'); await p.waitForSelector('#dialog[open] .mv-dialog');
  await tick(['EX-803']); await p.selectOption('#dialog .mv-dest select', '+new'); await p.click(okBtn);
  await p.waitForSelector('#dialog[open] .op-form'); await p.click('#dialog .op-form button:has-text("Cancel")'); await gone();
  ok(JSON.stringify(await at()) === JSON.stringify(w), 'Cancel on the new Mission: nothing moved');

  // 3. One to a new Mission, the other two closed, with the Mission.
  await page(); await p.click('.op-move-btn'); await p.waitForSelector('#dialog[open] .mv-dialog');
  await tick(['EX-803']); await p.selectOption('#dialog .mv-dest select', '+new'); await p.check('#dialog .mv-rest input');
  ok(/close the 2 cases not ticked/.test(await p.textContent('.mv-rest')) && (await p.textContent(okBtn)).trim() === 'Move 1 Case and Close', 'says what is closed');
  await p.click(okBtn); await p.waitForSelector('#dialog[open] .op-form');
  await p.fill('#dialog [name=number]', 'OP-803'); await p.fill('#dialog [name=name]', 'Example Three'); await p.click('#dialog button[type=submit]');
  await p.waitForSelector('#dialog[open] .close-form', { timeout: 15000 });
  ok((await p.$$('#dialog .close-pick-row')).length === 2, 'the two left, each with how it ended');
  await p.screenshot({ path: `${SP}/close.png` });
  for (const s of await p.$$('#dialog .close-disp')) await s.selectOption('unfounded');
  await p.fill('#dialog [aria-label="Closed by"]', 'Det. Example');
  await p.click('#dialog .close-form button[type=submit]');
  await p.waitForSelector('#dialog[open] button:has-text("Close Mission")', { timeout: 15000 }); await p.click('#dialog[open] button:has-text("Close Mission")');
  await p.waitForFunction((i) => Vault.getOperation(i).status === 'Closed' && location.hash === `#/operation/${i}` && !document.querySelector('#dialog[open]'), id, { timeout: 15000 });
  w = await at();
  ok(w['EX-803'] === 'OP-803 Open' && w['EX-804'] === 'OP-801 Closed' && w['EX-805'] === 'OP-801 Closed', `moved and closed: ${JSON.stringify(w)}`);

  // 4. General Files: Select All, into a Mission; a closed Mission is not offered.
  await p.evaluate(() => { location.hash = '#/general'; }); await p.waitForSelector('.gen-move-btn'); await p.click('.gen-move-btn'); await p.waitForSelector('#dialog[open] .mv-dialog');
  ok(!(await p.$('.mv-rest')) && !/OP-801/.test(await p.textContent('.mv-dest select')), 'no closing here, and no closed Mission in the list');
  const all = (await p.$$('#dialog .bulk-row')).length;
  await p.click('.mv-all'); await p.selectOption('#dialog .mv-dest select', { label: 'OP-802 - Example Two' }).catch(async () => { const v = await p.$eval('.mv-dest select', (s) => [...s.options].find((o) => /OP-802/.test(o.textContent)).value); await p.selectOption('#dialog .mv-dest select', v); });
  await p.click(okBtn); await gone();
  await p.waitForFunction((n) => Vault.data.cases.filter((c) => (Vault.getOperation(c.operationId) || {}).number === 'OP-802').length === n, all);
  await p.waitForFunction(() => !/Moving \d/.test(document.body.textContent));
  w = await at();
  ok(['EX-801', 'EX-802', 'EX-811', 'EX-812', 'EX-813'].every((n) => w[n] === 'OP-802 Open'), `all in the Mission: ${JSON.stringify(w)}`);

  // 5. Select Cases: from a Mission to another one (it used to stop), and to General Files.
  const bulk = async (nums, label) => {
    await p.click('#btn-side-more'); await p.click('#btn-side-bulk'); await p.waitForSelector('#dialog[open] .bulk-list'); await tick(nums);
    const v = await p.$eval('#dialog [aria-label="Move to"]', (s, t) => [...s.options].find((o) => o.textContent.includes(t)).value, label);
    await p.selectOption('#dialog [aria-label="Move to"]', v); await p.click('#dialog .bulk-pair button:has-text("Move")'); await gone();
  };
  await bulk(['EX-811'], 'OP-803');
  await p.waitForFunction(() => (Vault.getOperation(Vault.data.cases.find((c) => c.number === 'EX-811').operationId) || {}).number === 'OP-803');
  await p.waitForTimeout(500);
  await bulk(['EX-812', 'EX-813'], 'General Files');
  await p.waitForFunction(() => ['EX-812', 'EX-813'].every((n) => !Vault.data.cases.find((c) => c.number === n).operationId));
  await p.waitForTimeout(500);
  w = await at();
  ok(w['EX-811'] === 'OP-803 Open' && w['EX-812'] === 'GF Open' && w['EX-813'] === 'GF Open', `Select Cases: ${JSON.stringify(w)}`);

  // 6. Everything out, and only the Mission closed.
  const two = await p.evaluate(() => Vault.listOperations().find((o) => o.number === 'OP-802').id);
  await p.evaluate((i) => { location.hash = `#/operation/${i}`; }, two); await p.waitForFunction(() => /OP-802/.test((document.querySelector('.op-page h1') || {}).textContent || '')); await p.click('.op-move-btn'); await p.waitForSelector('#dialog[open] .mv-dialog');
  for (const width of [1366, 800]) { await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(250); ok(await p.$eval('#dialog', (d) => d.scrollWidth <= d.clientWidth + 1), `fits at ${width}`); }
  await p.setViewportSize({ width: 1366, height: 900 });
  await p.click('.mv-all'); await p.selectOption('#dialog .mv-dest select', ''); await p.check('#dialog .mv-rest input'); await p.click(okBtn);
  await p.waitForFunction((i) => Vault.getOperation(i).status === 'Closed', two, { timeout: 15000 });
  w = await at();
  ok(w['EX-801'] === 'GF Open' && w['EX-802'] === 'GF Open', `the Mission is closed, its cases still open: ${JSON.stringify(w)}`);
  await p.waitForTimeout(300); await p.screenshot({ path: `${SP}/after.png` });
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
