// v1.201: Rename for the files in Other Files and the templates: copied, compared, then the old one
// removed; certificate details go along; nothing left under the old name. Made-up names only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { load, get } = require('./helpers/load-app.js');
const { MemDirectoryHandle } = require('./helpers/mem-fs.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('renaming a file of Other Files and a template', async () => {
  globalThis.location = new URL('http://127.0.0.1:8517/');
  load('js/checker/nlp.js', 'js/drafts/draft-core.js', 'js/casefiles.js', 'js/fs.js', 'js/helper-fs.js', 'js/operation.js', 'js/vault.js');
  const Vault = get('Vault'); const FS = get('FS');
  const ssd = new MemDirectoryHandle('V');
  await Vault.load(await Vault.create(ssd));
  const names = async (f) => (await Vault.listShared('other', f)).map((x) => x.base);

  await Vault.addShared('other', '', new File(['one'], 'Doe Snapchat.pdf'));
  await Vault.addShared('other', '', new File(['two'], 'Roe.pdf'));
  const f = await Vault.readShared('other', '', 'Doe Snapchat.pdf');
  await Vault.writeLibraryText('@other//Doe Snapchat.pdf', f.size, f.lastModified, 'text');
  assert.strictEqual(await Vault.renameShared('other', '', 'Doe Snapchat.pdf', 'Snapchat Warrant 1'), 'Snapchat Warrant 1.pdf');
  assert.deepStrictEqual(await names(''), ['Roe.pdf', 'Snapchat Warrant 1.pdf']);
  assert.strictEqual(await (await Vault.readShared('other', '', 'Snapchat Warrant 1.pdf')).text(), 'one');
  assert.strictEqual(await Vault.readLibraryText('@other//Doe Snapchat.pdf', f.size, f.lastModified), null, 'its text under the old name is gone');

  // A name that is taken, empty or hidden; the ending typed too; only capitals.
  await assert.rejects(Vault.renameShared('other', '', 'Roe.pdf', 'snapchat warrant 1'), /already a file named/);
  for (const bad of ['', '  ', '.hidden', '.pdf']) await assert.rejects(Vault.renameShared('other', '', 'Roe.pdf', bad), /Give the file a name/);
  await assert.rejects(Vault.renameShared('other', '', 'Gone.pdf', 'X'), /not there any more/);
  await assert.rejects(Vault.renameShared('op-1', '', 'Roe.pdf', 'X'), /Other Files/);
  assert.strictEqual(await Vault.renameShared('other', '', 'Roe.pdf', 'ROE.pdf'), 'ROE.pdf');
  assert.deepStrictEqual(await names(''), ['ROE.pdf', 'Snapchat Warrant 1.pdf']);
  assert.ok(!/[\\/:]/.test(await Vault.renameShared('other', '', 'ROE.pdf', 'a/b:c')), 'no characters a file name can\'t have');

  // A copy that does not come out the same: the old file stays.
  await Vault.addShared('other', 'DEA Files', new File(['three'], 'Poe.pdf'));
  const real = FS.writeData;
  FS.writeData = (d, n, x) => real(d, n, n === 'New.pdf' ? new Blob(['thr']) : x);
  try { await assert.rejects(Vault.renameShared('other', 'DEA Files', 'Poe.pdf', 'New'), /keeps the old one/); } finally { FS.writeData = real; }
  assert.deepStrictEqual(await names('DEA Files'), ['Poe.pdf']);

  // A certificate: its details, its place in the order; its small picture under the old name goes.
  await Vault.addShared('other', 'Training', new File(['c'], 'Cert Doe.pdf'));
  await Vault.saveTraining({ 'Cert Doe.pdf': { course: 'CPR' }, '.order': ['Z.pdf', 'Cert Doe.pdf'] });
  await Vault.saveSharedThumb('other', 'Training', 'Cert_Doe.pdf~1-2.png', new Blob(['p']));
  await Vault.renameShared('other', 'Training', 'Cert Doe.pdf', 'CPR');
  assert.deepStrictEqual(await Vault.readTraining(), { '.order': ['Z.pdf', 'CPR.pdf'], 'CPR.pdf': { course: 'CPR' } });
  assert.ok(!(await Vault.readSharedThumb('other', 'Training', 'Cert_Doe.pdf~1-2.png')));

  const t = await Vault.saveLibraryFile('House Warrant', 'Doe house.docx', new File(['w'], 'Doe house.docx'));
  assert.strictEqual(await Vault.renameLibraryFile(t, 'House Warrant 1'), 'House Warrant/House Warrant 1.docx');
  assert.deepStrictEqual((await Vault.listLibrary()).map((x) => x.path), ['House Warrant/House Warrant 1.docx']);
  Vault.close();
});

test('the version', () => {
  assert.match(read('js/vault.js'), /const APP_VERSION = '1\.201\.0'/);
  assert.match(read('sw.js'), /const VERSION = '1\.201\.0'/);
});
