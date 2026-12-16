// v1.188: the Library as folders, its files shown as they were saved (Word as a page, Markdown
// formatted), and the examples by type as one list. (Templates joined it in v1.198: v1198.js.) All data is made up (Doe / Roe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs } = await boot(1366, 900);
  await p.evaluate(async () => {
    await CVLazy.reports();
    const docx = CVDocx.buildDocx('# REPORT OF INVESTIGATION\n\n**Case No.** {{case.number}}\n\n1. On March 14, 2026, SA Doe bought **3.5 grams** of cocaine from John Roe.', { title: 'DEA-6 Example' });
    await Vault.saveLibraryFile('Report examples', 'DEA-6 Example Buy.docx', new File([docx], 'x.docx'));
    await Vault.saveLibraryFile('Report examples', 'DEA-7 Example.md', new File(['# DEA-7\n\n**Exhibit 1**: 3.5 g cocaine'], 'b.md'));
    await Vault.saveLibraryFile('Directives', 'Evidence Directive.txt', new File(['Handle evidence by the book.'], 'c.txt'));
    const meta = await Vault.readLibraryMeta();
    meta.items['Report examples/DEA-6 Example Buy.docx'] = { docType: 'dea6' };
    meta.items['Report examples/DEA-7 Example.md'] = { docType: 'dea7' };
    await Vault.writeLibraryMeta(meta);
    const box = document.createElement('div'); box.id = 'lib-test'; box.className = 'vault-content';
    box.append(CVLibraryUI.librarySection());
    document.querySelector('#main').replaceChildren(box);
  });
  await p.waitForSelector('.lib-folder-head');
  await p.waitForTimeout(600);

  // 1. Folders, closed to start; the examples by type in one list.
  const heads = await p.$$eval('.lib-folder-head', (x) => x.map((e) => [e.textContent.replace(/\s+/g, ' ').trim(), e.getAttribute('aria-expanded')]));
  ok(heads.length === 15 && heads.every(([, open]) => open === 'false') && heads.some(([t]) => /^Reports\s*2 files/.test(t)), `the Library's folders: ${JSON.stringify(heads)}`);
  ok(!(await p.$('.lib-cov')) && !!(await p.$('select.lib-type-filter')), 'the examples by type are one list, not a row of boxes');
  const opts = await p.$$eval('select.lib-type-filter option', (o) => o.map((x) => x.textContent));
  ok(opts[0] === 'All Types (3 files)' && opts.includes('DEA Style: 1 example') && opts.includes('DEA 7a: none yet'), `its choices: ${opts.slice(0, 4).join(' | ')}`);
  await p.selectOption('select.lib-type-filter', 'dea7');
  await p.waitForTimeout(400);
  const shown = await p.$$eval('.lib-open', (x) => x.map((e) => e.textContent.trim()));
  ok(shown.join() === 'DEA-7 Example.docx', `choosing DEA 7 opens the folder with only those: ${shown}`);
  await p.selectOption('select.lib-type-filter', '');
  await p.waitForTimeout(400);

  // 2. Files open as they were saved.
  await p.click('.lib-open:has-text("DEA-6 Example Buy")');
  await p.waitForSelector('#dialog[open] .docx-page', { timeout: 10000 });
  await p.waitForFunction(() => /REPORT OF INVESTIGATION/.test(document.querySelector('#dialog[open] .docx-page').textContent));
  ok(!!(await p.$('#dialog[open] .docx-page strong')), 'a Word file is shown as a page, bold kept');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.click('.lib-open:has-text("DEA-7 Example")');
  await p.waitForSelector('#dialog[open] .docx-page strong', { timeout: 10000 });
  ok(/Exhibit 1/.test(await p.textContent('#dialog[open] .docx-page strong')), 'an old Markdown sample is a Word file now (v1.199), bold kept');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  console.log('errors', JSON.stringify(errs));
  await b.close();
})();
