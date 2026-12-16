// v1.198: Templates and the Library as one: drop finished Word and PDF documents, sorted by name or by
// the folder they land on; Use and New Report start from one with the old case's details marked to
// fill; Draft with AI's lists; Save as Template. All data is made up (Doe / Roe, Example City).
const fs = require('fs');
const path = require('path');
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);
const SP = `${process.env.SP}/v1198`;

(async () => {
  fs.mkdirSync(SP, { recursive: true });
  const { b, p, errs, ids } = await boot(1366, 900);
  const toasts = () => p.$$eval('.toast', (x) => x.map((e) => e.textContent).join(' | '));
  // A real PDF, printed by the browser; and a Word file made by the app's own writer.
  const page = await b.newPage();
  await page.setContent('<h1>PRESERVATION LETTER</h1><p>Please preserve all records for the account of John Roe, telephone 312-555-0147, for ninety days.</p>');
  const pdf = (await page.pdf({ format: 'Letter' })).toString('base64'); await page.close();
  await p.evaluate(async (pdf64) => {
    await Vault.updateSettings({ affiant: { name: 'Sam Example', title: 'Officer', agency: 'Example City Police Department' } });
    const word = CVDocx.buildDocx('# SEARCH WARRANT\n\n**Case No.** {{case.number}}\n\nOfficer Sam Example states that John Roe, DOB 01/02/1980, lives at 123 Example Street. John Roe can be reached at 312-555-0147.\n\n1. The affiant has training and experience.', { title: 'x' });
    window.__f = {
      house: new File([word], 'House Warrant - Example.docx'), unsure: new File([word], 'Warrant 14.docx'),
      letter: new File([Uint8Array.from(atob(pdf64), (c) => c.charCodeAt(0))], 'Preservation letter Example.pdf'),
      doc: new File(['x'], 'Old.doc'), fake: new File(['not word'], 'Fake.docx'), txt: new File(['x'], 'x.xyz') };
    window.__drop = (sel, names) => {
      const dt = new DataTransfer(); names.forEach((n) => dt.items.add(window.__f[n]));
      const el = document.querySelector(sel);
      el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      const lit = [...document.querySelectorAll('[data-section="library"] .over')].map((x) => x.dataset.kind || 'zone');
      const e = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }); el.dispatchEvent(e);
      return { lit, prevented: e.defaultPrevented };
    };
  }, pdf);
  const open = async () => { await p.evaluate(() => { CaseVaultUI.showVaultPanel('library'); }); await p.waitForSelector('#dialog[open] .lib-folder-head'); await p.waitForTimeout(500); };
  const paths = () => p.evaluate(async () => (await Vault.listLibrary()).map((f) => f.path));

  // 1. One section, the folders in order.
  await open();
  ok((await p.$$('#dialog [data-section="library"]')).length === 1 && !(await p.$('#dialog [data-section="templates"]')) && (await p.$$eval('.vault-nav-item', (x) => x.map((e) => e.textContent.trim()))).filter((t) => /^(Templates|Library)$/.test(t)).join() === 'Templates', 'Settings has one Templates section');
  const names = await p.$$eval('.lib-folder-name', (x) => x.map((e) => e.textContent));
  ok(names.join() === 'Vehicle Warrant,House Warrant,Electronic Warrant,Person Warrant,Subpoena,Preservation Letter,Case Summary,Reports,Directives,Other', `the folders: ${names}`);

  // 2. Dropped together: sorted by name; what isn't Word or PDF says why.
  const d1 = await p.evaluate(() => window.__drop('.tpl-drop', ['house', 'letter', 'unsure', 'doc', 'fake', 'txt']));
  await p.waitForFunction(() => document.querySelectorAll('.lib-row').length === 3, null, { timeout: 15000 });
  ok(d1.prevented && d1.lit.join() === 'zone', `the drop area lights up: ${JSON.stringify(d1)}`);
  ok((await paths()).join() === 'House Warrant/House Warrant - Example.docx,Other/Warrant 14.docx,Preservation Letter/Preservation letter Example.pdf', `sorted: ${await paths()}`);
  const t1 = await toasts();
  ok(/Old\.doc is an old Word file/.test(t1) && /Fake\.docx could not be read/.test(t1) && /x\.xyz is not a Word/.test(t1) && /choose it in Other/.test(t1), `said why: ${t1.slice(0, 500)}`);
  await p.locator('#dialog').screenshot({ path: `${SP}/templates.png` });

  // 3. Dropped on a folder: that kind. The kind list moves a file.
  const d2 = await p.evaluate(() => window.__drop('.lib-folder[data-kind="vehicle"]', ['unsure']));
  await p.waitForSelector('.lib-folder[data-kind="vehicle"] .lib-row');
  ok(d2.lit.join() === 'vehicle', 'the folder under the file lights up');
  await p.selectOption('.lib-folder[data-kind="other"] .lib-move', 'person');
  await p.waitForSelector('.lib-folder[data-kind="person"] .lib-row');
  ok((await paths()).includes('Person Warrant/Warrant 14.docx') && !(await paths()).some((x) => x.startsWith('Other/')), 'the kind list moves it');

  // 4. The file is kept byte for byte, opens as saved, and Settings comes back.
  ok(await p.evaluate(async () => { const a = new Uint8Array(await (await Vault.readLibraryFile('House Warrant/House Warrant - Example.docx')).arrayBuffer()); const c = new Uint8Array(await window.__f.house.arrayBuffer()); return a.length === c.length && a.every((v, i) => v === c[i]); }), 'kept exactly as it was');
  await p.click('.lib-open:has-text("Preservation letter Example.pdf")');
  await p.waitForSelector('#dialog[open] .preview-pdf', { timeout: 15000 });
  await p.keyboard.press('Escape');
  await p.waitForSelector('#dialog[open] .lib-folder.open .lib-row', { timeout: 10000 });
  ok(true, 'a PDF opens in the viewer; Settings comes back with its folders open');

  // 5. Use with no case open says so; with one open it starts a report, the old details marked.
  await p.click('.lib-folder[data-kind="house"] .lib-use'); await p.waitForTimeout(300);
  ok(/Open a case first/.test(await toasts()), 'Use needs an open case');
  await p.keyboard.press('Escape');
  await p.evaluate((i) => { localStorage.setItem('cv.editMode', 'markdown'); location.hash = `#/case/${i}/reports`; }, ids.c);
  await p.waitForSelector('.reports-table, .empty-state, .new-menu', { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  await open();
  await p.click('.lib-folder[data-kind="house"] .lib-use');
  await p.waitForFunction(() => /\/reports\/./.test(location.hash), null, { timeout: 15000 });
  const draft = await p.evaluate(async (i) => Vault.readDraft(i, 'house-warrant-example'), ids.c);
  ok(!/Roe|312-555|123 Example|01\/02\/1980/.test(draft.body), `nothing of the old case's names and numbers: ${draft.body}`);
  ok((draft.body.match(/\[CONFIRM: name 1\]/g) || []).length === 2 && /\[CONFIRM: phone 1\]/.test(draft.body), 'the same person gets the same mark');
  ok(/Sam Example/.test(draft.body) && /EX-100/.test(draft.body) && /^# SEARCH WARRANT/m.test(draft.body), 'your own name stays, {{case.number}} is filled, the heading is kept');
  ok(draft.meta.type === 'affidavit' && /still the old case's/.test(await toasts()), 'an affidavit, with the warning to read it all');

  const twice = await p.evaluate(() => CVLibraryUI.blankOut('Officer Pat Roe, Star 12345, met DOE, John M/W/30.\n\nJohn Doe ran. Doe fell. Roe wrote his Star number.').text);
  ok(!/Roe|DOE|Doe/.test(twice) && /his Star number/.test(twice), `a name found once is found everywhere, and "Star" is no name: ${JSON.stringify(twice)}`);

  // 6. New Report → Template: by kind; from a PDF.
  const viaNew = await p.evaluate(async (i) => { const l = await CVLibraryUI.templates(); const s = document.createElement('select'); s.append(...CVLibraryUI.templateOptions(l)); return { groups: [...s.querySelectorAll('optgroup')].map((g) => g.label), slug: await CVLibraryUI.startReport(i, l.find((x) => /\.pdf$/.test(x.name)), { title: 'My letter', type: 'other' }) }; }, ids.c);
  const letter = await p.evaluate(async (i) => Vault.readDraft(i, 'my-letter'), ids.c);
  ok(viaNew.groups.join() === 'Vehicle Warrant,House Warrant,Person Warrant,Preservation Letter' && /PRESERVATION LETTER/.test(letter.body) && /ninety days/.test(letter.body) && !/Roe|312-555/.test(letter.body), `from a PDF: ${JSON.stringify(letter.body)}`);
  await p.evaluate((i) => CaseVaultUI.go(i, 'reports'), ids.c);
  await p.waitForTimeout(1200);
  await p.locator('#main button:has-text("New"), #main summary:has-text("New")').first().click(); await p.waitForTimeout(300);
  const rep = p.locator('button:visible:has-text("Report")').filter({ hasText: /^\s*(New )?Report/ }).first();
  if (!(await p.$('#dialog[open] select[aria-label="Start from"]'))) await rep.click();
  await p.waitForSelector('#dialog[open] select[aria-label="Start from"]', { timeout: 8000 });
  await p.selectOption('#dialog[open] select[aria-label="Start from"]', 'template');
  await p.selectOption('#dialog[open] select[aria-label="Template"]', 'House Warrant/House Warrant - Example.docx');
  ok((await p.inputValue('#dialog[open] select[aria-label="Document type"]')) === 'affidavit', 'a warrant suggests Affidavits');
  await p.locator('#dialog').screenshot({ path: `${SP}/new-report.png` });
  await p.fill('#dialog[open] input[aria-label="Report title"]', 'Second house');
  await p.click('#dialog[open] button:has-text("Create Report")');
  await p.waitForFunction(() => /\/reports\/./.test(location.hash), null, { timeout: 15000 });
  ok(/CONFIRM: name 1/.test((await p.evaluate(async (i) => Vault.readDraft(i, 'second-house'), ids.c)).body), 'New Report → Template makes the report');

  // 7. Save as Template from a report: anonymized, as a Word file, in the kind chosen.
  await p.evaluate(async (i) => { await Vault.saveDraft(i, 'sub', { title: 'Subpoena bank', type: 'subpoena' }, '# SUBPOENA\n\nRecords of Jane Poe, 312-555-0199.'); CaseVaultUI.go(i, 'reports', 'sub'); }, ids.c);
  await p.waitForFunction(() => (document.querySelector('#main input[aria-label="Report title"], #main .draft-title') || {}).value === 'Subpoena bank' || document.querySelector('.export-menu')); await p.waitForTimeout(1500);
  await p.click('.export-menu summary'); await p.click('.export-menu .use-example');
  await p.waitForSelector('#dialog[open] .scrub-form select[aria-label="Kind"]');
  ok((await p.inputValue('#dialog[open] select[aria-label="Kind"]')) === 'subpoena', 'the kind is suggested');
  await p.click('#dialog[open] button[type=submit]'); await p.waitForTimeout(900);
  const saved = await p.evaluate(async (i) => ({ list: (await Vault.listLibrary()).map((f) => f.path), text: (await CVLibraryUI.templateText('Subpoena/Subpoena bank.docx', await Vault.getCase(i))).text }), ids.c);
  ok(saved.list.includes('Subpoena/Subpoena bank.docx') && !/Poe|0199/.test(saved.text) && /\[CONFIRM: name 1\]/.test(saved.text), `kept as Word, no names: ${JSON.stringify(saved.text)}`);

  // 8. An old template moves in by itself; Start an arrest report uses the form, not a warrant.
  await p.evaluate(async () => { await Vault.saveTemplate('Arrest form.md', '# Arrest form\n\nName {{arrest.name}}'); });
  await open();
  ok((await paths()).includes('Other/Arrest form.docx'), 'an old template is in Other');
  await p.click('.lib-folder[data-kind="other"] .lib-folder-head').catch(() => {});
  await p.keyboard.press('Escape');
  ok(await p.evaluate(async () => (await CVLibraryUI.hasPlaceholders('Other/Arrest form.docx')) && !(await CVLibraryUI.hasPlaceholders('House Warrant/House Warrant - Example.docx'))), 'only a form with {{arrest.…}} fills an arrest report');

  // 9. Delete asks, then Settings comes back. At 1366 and 800 wide nothing is cut off.
  await open();
  await p.click('.lib-folder[data-kind="person"] .danger-icon');
  await p.click('#dialog[open] button:has-text("Delete")');
  await p.waitForSelector('#dialog[open] .lib-folder-head', { timeout: 10000 }); await p.waitForTimeout(500);
  ok(!(await paths()).some((x) => x.startsWith('Person Warrant/')), 'deleted, and back in Settings');
  for (const w of [1366, 800]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(300);
    const over = await p.$$eval('#dialog .lib-row', (x) => x.filter((e) => e.scrollWidth > e.clientWidth + 1).length);
    await p.locator('#dialog').screenshot({ path: `${SP}/w${w}.png` });
    ok(over === 0, `rows fit at ${w}`);
  }
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
