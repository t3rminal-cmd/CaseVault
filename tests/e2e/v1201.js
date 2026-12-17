// v1.201: Rename in Other Files and in Settings → Templates: the new name shows under Write Like, the
// file's text, type and the Write Like choice go with it, and the AI never gets a file's name.
// All data is made up (Doe / Roe, Example City).
const fs = require('fs');
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);
const SP = `${process.env.SP || '.'}/v1201`;

(async () => {
  fs.mkdirSync(SP, { recursive: true });
  const { b, p, errs } = await boot(1366, 900);
  const OLD = '@other//Marlon Quill Snapchat warrant.docx';
  await p.evaluate(async (old) => {
    const doc = (n) => new File([CVDocx.buildDocx('# SEARCH WARRANT\n\nOn a date in May, the investigator reviewed the account and observed a video that the suspect posted about an item for sale.', { title: 'x' })], n);
    await Vault.addShared('other', '', doc('Marlon Quill Snapchat warrant.docx'));
    await Vault.addShared('other', '', new File(['x'], 'photo.txt'));
    await Vault.saveLibraryFile('House Warrant', 'Quill house.docx', doc('Quill house.docx'));
    await CVLibraryUI.readGoBys();
    await Vault.updateSettings({ narrativeLike: old });
  }, OLD);

  // 1. The Narrative Helper is open, with the file chosen.
  await p.evaluate(() => { location.hash = '#/narrative'; });
  await p.waitForFunction(() => /Quill Snapchat/.test((document.querySelector('.nh-like') || { selectedOptions: [] }).selectedOptions[0]?.textContent || ''), null, { timeout: 15000 });
  ok(true, 'Write Like shows the subject\'s name');
  await p.evaluate(() => CVNarrativeHelper.close());

  // 2. Rename in Other Files on the home page.
  await p.evaluate(() => { location.hash = '#/'; });
  await p.waitForSelector('.shared-files[data-key="other"]', { state: 'attached', timeout: 15000 });
  await p.evaluate(() => { for (let x = document.querySelector('.shared-files[data-key="other"]'); x; x = x.parentElement) { if (x.tagName === 'DETAILS') x.open = true; x.hidden = false; } });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const t = [...document.querySelectorAll('.shared-files[data-key="other"] .shared-tile, .shared-files[data-key="other"] .tab')].find((x) => /^\s*\d*\s*Other/.test(x.textContent.trim()) || /Other\s*\d*$/.test(x.textContent.trim())); if (t && t.getAttribute('aria-expanded') !== 'true') t.click(); });
  await p.waitForSelector('.shared-files[data-key="other"] .shared-rename', { state: 'attached', timeout: 8000 });
  ok((await p.$$('.shared-files[data-key="other"] .shared-rename')).length === 2, 'a Rename button on each file, whatever its kind');
  await p.evaluate(() => [...document.querySelectorAll('.shared-rename')].find((x) => /Quill/.test(x.textContent)).click());
  await p.waitForSelector('#dialog[open] .lib-rename');
  ok((await p.inputValue('#dialog[open] .lib-rename input')) === 'Marlon Quill Snapchat warrant', 'the name without its ending');
  await p.locator('#dialog').screenshot({ path: `${SP}/rename.png` });
  await p.fill('#dialog[open] .lib-rename input', 'Example 1'); await p.click('#dialog[open] button[type=submit]');
  await p.waitForFunction(() => /Example 1\.docx/.test(document.querySelector('.shared-files[data-key="other"]').textContent) && !/Quill/.test(document.querySelector('.shared-files[data-key="other"]').textContent), null, { timeout: 8000 });
  ok(true, 'the list shows the new name');
  const it = await p.evaluate(async () => (await CVLibraryUI.goBys()).find((i) => i.name === 'Example 1.docx'));
  ok(it.ready && it.docType === 'warrant' && it.category === 'electronic', `read already, still an electronic warrant: ${JSON.stringify([it.ready, it.docType, it.category])}`);

  // 3. Write Like: the new name, still chosen. Nothing in CaseVault's own files has the old one.
  await p.evaluate(() => CVNarrativeHelper.open()); await p.waitForTimeout(300);
  const like = await p.evaluate(() => ({ text: document.querySelector('.nh-like').selectedOptions[0].textContent, all: document.querySelector('.nh-like').textContent, set: Vault.data.settings.narrativeLike }));
  ok(like.text === 'Example 1' && !/Snapchat/.test(like.all) && like.set === '@other//Example 1.docx', `Write Like: ${JSON.stringify(like.text)}`);
  await p.evaluate(() => CVNarrativeHelper.close());
  ok(await p.evaluate(async () => !/Marlon/.test(JSON.stringify(await Vault.readLibraryMeta()) + JSON.stringify(Vault.data.settings))), 'the old name is gone from the settings and the list of types');

  // 4. A template in Settings; Settings comes back. The AI gets no file names.
  await p.evaluate(() => { CaseVaultUI.showVaultPanel('library'); });
  await p.waitForSelector('#dialog[open] .lib-folder[data-kind="house"] .lib-folder-head');
  await p.click('.lib-folder[data-kind="house"] .lib-folder-head');
  await p.click('.lib-folder[data-kind="house"] .lib-row button:has-text("Rename")');
  await p.waitForSelector('#dialog[open] .lib-rename');
  const ai = await p.evaluate(async () => JSON.stringify([await CVLibraryUI.relevantFor('suspect posted video'), await CVLibraryUI.texts(['House Warrant/Quill house.docx'], null, { scrub: true })]));
  ok(!/Quill/.test(ai) && /posted/.test(ai), `an example goes to the AI without its file name: ${ai.slice(0, 260)}`);
  await p.fill('#dialog[open] .lib-rename input', 'House 1'); await p.click('#dialog[open] button[type=submit]');
  await p.waitForSelector('#dialog[open] .lib-row:has-text("House 1.docx")', { timeout: 8000 });
  ok(true, 'renamed, and back in Settings');
  for (const w of [1366, 800]) { await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(300);
    ok((await p.$$eval('#dialog .lib-row', (x) => x.filter((e) => e.scrollWidth > e.clientWidth + 1).length)) === 0, `rows fit at ${w}`); }
  console.log('errors', JSON.stringify(errs));
  await b.close();
})().catch((e) => { console.log('FAIL', e.message); process.exit(1); });
