// v1.199: go-bys: Word and PDF files in Other Files (USPIS, DEA, INET, Training, Other) are read where
// they are, a scan with OCR, and used by Draft with AI and New Report; .txt and .md templates become
// Word files. All data is made up (Doe / Roe, Example City).
const fs = require('fs');
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);
const SP = `${process.env.SP}/v1199`;

(async () => {
  fs.mkdirSync(SP, { recursive: true });
  const { b, p, errs, ids } = await boot(1366, 900);
  const page = await b.newPage();
  await page.setContent('<h1>GRAND JURY SUBPOENA</h1><p>Example Wireless is commanded to produce the records of Suspect John Roe, telephone 312-555-0147, for March 2026.</p>');
  const pdf = (await page.pdf({ format: 'Letter' })).toString('base64');
  // A signed scan: a picture of a page, with no text in the PDF.
  await page.setViewportSize({ width: 1000, height: 1300 });
  await page.setContent('<body style="margin:60px;font:30px Arial"><h1>PRESERVATION REQUEST</h1><p>Please preserve all records of the account for ninety days under 18 U.S.C. 2703(f).</p></body>');
  const shot = (await page.screenshot()).toString('base64');
  await page.setContent(`<style>@page{margin:0}body{margin:0}</style><img style="width:100%" src="data:image/png;base64,${shot}">`);
  const scan = (await page.pdf({ format: 'Letter', printBackground: true })).toString('base64'); await page.close();

  // 1. Files put in Other Files, by CaseVault or by hand, with names that say nothing.
  await p.evaluate(async ([pdf64, scan64]) => {
    const f = (b64, n) => new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], n);
    await Vault.addShared('other', 'USPIS Files', f(pdf64, 'signed 0042.pdf'));
    await Vault.addShared('other', 'DEA Files', f(scan64, 'scan0007.pdf'));
    await Vault.addShared('other', 'INET Files', new File([CVDocx.buildDocx('# AFFIDAVIT\n\nI, Officer Sam Example, being duly sworn, state that Suspect Jane Poe sold suspect cocaine from the premises on a date in March. Jane Poe left.', { title: 'x' })], 'final.docx'));
    await Vault.addShared('other', 'INET Files', new File(['a,b'], 'list.csv'));
    await Vault.addShared('other', 'Training', f(pdf64, 'cert.pdf'));
    await Vault.saveTraining({ 'cert.pdf': { course: 'Example course', date: '2026-01-02' } });
    await Vault.addShared('other', '', f(pdf64, 'GJ subpoena bank.pdf'));
    // Old text templates, and one that must keep its form.
    await Vault.saveLibraryFile('Other', 'My form.md', new File(['# My form\n\n**Case** {{case.number}}\n\n1. First thing\n2. Second thing\n\nCall Sergeant Pat Roe.'], 'My form.md'));
    await Vault.saveLibraryFile('Directives', 'Rules.txt', new File(['Write dates in full.\nUse past tense.'], 'Rules.txt'));
    await Vault.writeLibraryMeta({ schema: 1, items: { 'Directives/Rules.txt': { docType: 'any', always: true } } });
  }, [pdf, scan]);
  await p.evaluate(() => { CaseVaultUI.showVaultPanel('library'); });
  await p.waitForSelector('#dialog[open] .lib-goby .lib-folder-head');
  const groups = await p.$$eval('.lib-goby', (x) => x.map((e) => `${e.querySelector('.lib-goby-name').textContent}:${e.querySelector('.muted').textContent.match(/\d+/)[0]}`));
  ok(groups.join() === 'USPIS Files:1,DEA Files:1,INET Files:1,Training:0,Other:1', `the folders of Other Files; a certificate and a .csv are left out: ${groups}`);
  ok(/Reading \d file/.test(await p.textContent('.lib-goby-wait')), 'says it is reading them');

  // 2. Templates are Word files now, with their settings.
  const lib = await p.evaluate(async () => ({ files: (await Vault.listLibrary()).map((f) => f.path), items: (await CVLibraryUI.items()).filter((i) => i.category === 'directives').map((i) => [i.name, i.always]),
    rules: (await CVLibraryUI.texts(['Directives/Rules.docx']))[0].text }));
  ok(lib.files.join() === 'Directives/Rules.docx,Other/My form.docx', `no .md or .txt left: ${lib.files}`);
  ok(JSON.stringify(lib.items) === '[["Rules.docx",true]]' && /Write dates in full\.[\s\S]*Use past tense\./.test(lib.rules), 'the directive is still always used, with its text');
  const form = await p.evaluate(async (i) => (await CVLibraryUI.templateText('Other/My form.docx', await Vault.getCase(i))).text, ids.c);
  ok(/EX-100/.test(form) && /Sergeant Pat Roe/.test(form) && /^1\. First thing\n2\. Second thing/m.test(form), `a form keeps its own names and is filled: ${JSON.stringify(form)}`);

  // 3. Read in the background: the scan with OCR; what each is, from its text.
  for (let i = 0; i < 90 && !(await p.evaluate(async () => (await CVLibraryUI.goBys()).every((x) => x.ready))); i++) await p.waitForTimeout(1000);
  const got = await p.evaluate(async () => Object.fromEntries((await CVLibraryUI.goBys()).map((i) => [i.name, i.docType])));
  ok(JSON.stringify(got) === JSON.stringify({ 'signed 0042.pdf': 'subpoena', 'scan0007.pdf': 'preservation', 'final.docx': 'affidavit', 'GJ subpoena bank.pdf': 'subpoena' }), `what each one is: ${JSON.stringify(got)}`);
  await p.waitForFunction(() => !document.querySelector('.lib-goby-wait'), null, { timeout: 8000 });
  await p.click('.lib-goby[data-kind="@other/USPIS Files"] .lib-folder-head');
  await p.click('.lib-goby[data-kind="@other/INET Files"] .lib-folder-head');
  await p.waitForFunction(() => document.querySelectorAll('.lib-goby .lib-row').length === 2, null, { timeout: 8000 });
  await p.waitForTimeout(3000); // the last redraw after reading
  ok(!(await p.$('.lib-goby .danger-icon')) && (await p.$$('.lib-goby .lib-row')).length === 2, 'rows with no delete: Other Files is where they are kept');
  await p.locator('.lib-goby-head').scrollIntoViewIfNeeded();
  await p.locator('#dialog').screenshot({ path: `${SP}/gobys.png` });

  // 4. The AI gets them without the names.
  const ai = await p.evaluate(async () => ({ ask: await CVLibraryUI.relevantFor('suspect sold cocaine from the premises affidavit'), draft: (await CVLibraryUI.texts(['@other/INET Files/final.docx'], null, { scrub: true }))[0].text }));
  ok(/sold suspect cocaine/.test(ai.ask) && !/Poe/.test(ai.ask) && !/Poe/.test(ai.draft) && /\[NAME_1\]/.test(ai.draft), `names swapped: ${JSON.stringify(ai).slice(0, 600)}`);

  // 5. A report starts from one; the file itself is not touched.
  const made = await p.evaluate(async (i) => { const it = (await CVLibraryUI.templates()).find((x) => x.name === 'signed 0042.pdf'); const s = await CVLibraryUI.startReport(i, it); return { body: (await Vault.readDraft(i, s)).body, type: (await Vault.readDraft(i, s)).meta.type, still: !!(await Vault.readShared('other', 'USPIS Files', 'signed 0042.pdf')) }; }, ids.c);
  ok(made.still && made.type === 'subpoena' && /GRAND JURY SUBPOENA/.test(made.body) && !/Roe|312-555/.test(made.body) && /\[CONFIRM: name 1\]/.test(made.body), `from a go-by: ${JSON.stringify(made.body)}`);
  const opt = await p.evaluate(async () => { const s = document.createElement('select'); s.append(...CVLibraryUI.templateOptions(await CVLibraryUI.templates())); return [...s.querySelectorAll('optgroup')].map((g) => g.label).join(); });
  ok(opt === 'Other,Other Files → USPIS Files,Other Files → DEA Files,Other Files → INET Files,Other Files → Other', `New Report lists them: ${opt}`);

  // 6. Turned off: not used. Deleted in Other Files: gone, with its text.
  await p.uncheck('.lib-goby[data-kind="@other/INET Files"] input[type=checkbox]');
  await p.waitForSelector('.lib-goby.off[data-kind="@other/INET Files"]');
  ok(await p.evaluate(async () => !(await CVLibraryUI.items()).some((i) => i.folder === 'INET Files') && !/cocaine/.test(await CVLibraryUI.relevantFor('suspect sold cocaine'))), 'a folder turned off is not read');
  await p.evaluate(() => Vault.deleteShared('other', 'DEA Files', 'scan0007.pdf'));
  ok(await p.evaluate(async () => !(await CVLibraryUI.items()).some((i) => /scan0007/.test(i.name))), 'a deleted file is gone');

  // 7. Dropped on a folder here: kept in Other Files.
  await p.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File([CVDocx.buildDocx('# CASE SUMMARY\n\nAn example summary of an example case.', { title: 'x' })], 'done.docx'));
    document.querySelector('.lib-goby[data-kind="@other/DEA Files"]').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); });
  await p.waitForSelector('.lib-goby[data-kind="@other/DEA Files"] .lib-row');
  ok((await p.evaluate(async () => (await Vault.listShared('other', 'DEA Files')).map((f) => f.base))).join() === 'done.docx', 'dropped here, kept in Other Files');
  for (const w of [1366, 800]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(1300);
    ok((await p.$$eval('#dialog .lib-row, #dialog .lib-folder-bar', (x) => x.filter((e) => e.scrollWidth > e.clientWidth + 1).length)) === 0, `rows fit at ${w}`);
    await p.locator('#dialog').screenshot({ path: `${SP}/w${w}.png` });
  }
  // 8. A Word file opens with its pictures: the letterhead's seal, a photo, one in a table; a kind the
  // browser can't show says so; a linked one is never fetched.
  const asked = []; p.on('request', (r) => { if (/example\.invalid/.test(r.url())) asked.push(r.url()); });
  await p.setViewportSize({ width: 1366, height: 900 });
  await p.evaluate(async () => {
    const png = await new Promise((res) => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#264'; g.fillRect(0, 0, 400, 200); c.toBlob(async (x) => res(new Uint8Array(await x.arrayBuffer())), 'image/png'); });
    const pic = (id, cx = 1905000, cy = 952500) => `<w:r><w:drawing><wp:inline><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="x" descr="Photo ${id}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
    const old = '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor><wp:extent cx="952500" cy="476250"/><a:blip r:embed="r1"/></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:shape style="width:75pt;height:37pt"><v:imagedata r:id="r1"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r>';
    const rel = (id, type, target, mode = '') => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"${mode}/>`;
    const bytes = CVDocx.zip([
      ['word/document.xml', `<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>SEARCH WARRANT</w:t></w:r></w:p><w:p>${pic('r1')}</w:p><w:tbl><w:tr><w:tc><w:p>${old}</w:p></w:tc></w:tr></w:tbl><w:p>${pic('r2')}</w:p><w:p>${pic('r3')}</w:p><w:sectPr><w:headerReference w:type="default" r:id="h1"/></w:sectPr></w:body></w:document>`],
      ['word/_rels/document.xml.rels', `<Relationships>${rel('r1', 'image', 'media/a.png')}${rel('r2', 'image', 'media/b.emf')}${rel('r3', 'image', 'https://example.invalid/x.png', ' TargetMode="External"')}${rel('h1', 'header', 'header1.xml')}</Relationships>`],
      ['word/header1.xml', `<w:hdr><w:p><w:r><w:t>EXAMPLE CITY POLICE</w:t></w:r>${pic('r1', 762000, 381000)}</w:p></w:hdr>`],
      ['word/_rels/header1.xml.rels', `<Relationships>${rel('r1', 'image', 'media/a.png')}</Relationships>`],
      ['word/media/a.png', png], ['word/media/b.emf', 'x']]);
    await Vault.addShared('other', 'DEA Files', new File([bytes], 'photos.docx'));
    CaseVaultUI.showVaultPanel('library');
  });
  await p.waitForSelector('.lib-open:has-text("photos.docx")'); await p.waitForTimeout(3500);
  await p.click('.lib-open:has-text("photos.docx")');
  await p.waitForSelector('#dialog[open] .docx-page img.docx-pic'); await p.waitForTimeout(600);
  const pics = await p.$$eval('#dialog .docx-page img.docx-pic', (x) => x.map((i) => [i.naturalWidth, i.style.width, !!i.closest('.docx-header'), !!i.closest('td')].join()));
  ok(pics.join(' ') === '400,80px,true,false 400,200px,false,false 400,100px,false,true', `pictures in the header, the page and a table, each once: ${pics.join(' ')}`);
  ok((await p.$$('#dialog .docx-nopic')).length === 2 && !asked.length, 'an EMF and a linked picture say so; nothing is fetched');
  await p.locator('#dialog').screenshot({ path: `${SP}/photos.png` });
  ok(!/\!\[|undefined/.test(await p.evaluate(async (i) => (await CVLibraryUI.templateText('@other/DEA Files/photos.docx', await Vault.getCase(i))).text, ids.c)), 'a report from it has the text only');
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
