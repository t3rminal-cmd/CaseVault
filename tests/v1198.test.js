// v1.198: Templates and the Library are one: finished Word or PDF documents in a folder per kind,
// sorted by file name; old templates move in; the old case's details are marked [CONFIRM: …].
// Made-up content only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../js/library.js');
const { load, get } = require('./helpers/load-app.js');
const { MemDirectoryHandle } = require('./helpers/mem-fs.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('a folder for each kind, and the old Warrant examples folder only as a leftover', () => {
  const shown = L.CATEGORIES.filter((c) => !c.legacy).map((c) => c.label);
  assert.deepStrictEqual(shown, ['Vehicle Warrant', 'House Warrant', 'Electronic Warrant', 'Person Warrant', 'Subpoena', 'Preservation Letter', 'Case Summary', 'Reports', 'Directives', 'Other']);
  assert.deepStrictEqual(L.CATEGORIES.filter((c) => c.legacy).map((c) => c.folder), ['Warrant examples']);
  assert.strictEqual(new Set(L.CATEGORIES.map((c) => c.folder.toLowerCase())).size, L.CATEGORIES.length);
});

test('a dropped file is sorted by its name', () => {
  const cases = {
    'Vehicle Warrant - Example.docx': 'vehicle', '2019 Honda car search warrant.pdf': 'vehicle', 'House_Warrant_Example_St.docx': 'house', 'SW apartment 2.pdf': 'house',
    'Search Warrant iPhone found in car.pdf': 'electronic', 'Instagram search warrant.docx': 'electronic', 'GPS warrant vehicle.docx': 'vehicle', 'GPS warrant.docx': 'electronic',
    'DNA warrant.pdf': 'person', 'Arrest Warrant Doe.docx': 'person', 'Grand jury subpoena bank.docx': 'subpoena', 'Facebook preservation letter.pdf': 'preservation',
    'Case Summary.docx': 'summary', 'DEA-6 buy.docx': 'examples', 'Arrest Report.docx': 'examples', 'Directive G03.pdf': 'directives',
    'Search warrant 14.pdf': null, 'scan0001.pdf': null, 'Caroline Doe.docx': null };
  for (const [name, want] of Object.entries(cases)) assert.strictEqual(L.guessCategory(name), want, name);
});

test('the folder gives the document type; a warrant starts an affidavit report', () => {
  assert.strictEqual(L.docTypeFor('house', 'scan0001.pdf'), 'warrant');
  assert.strictEqual(L.docTypeFor('examples', 'DEA-7 a.pdf'), 'dea7');
  assert.strictEqual(L.reportTypeOf('warrant'), 'affidavit');
  assert.strictEqual(L.reportTypeOf('preservation'), 'other');
  assert.strictEqual(L.reportTypeOf('subpoena'), 'subpoena');
});

test('Draft with AI: a warrant of the same kind comes first', () => {
  const items = ['vehicle', 'vehicle', 'vehicle', 'house'].map((category, i) => ({ path: `${category}/${i}.docx`, category, docType: 'warrant' }));
  assert.strictEqual(L.pickForDraft(items, 'affidavit', 3, 'residence').examples[0], 'house/3.docx');
  assert.ok(!L.pickForDraft(items, 'affidavit').examples.includes('house/3.docx'));
  assert.deepStrictEqual(L.pickForDraft([{ path: 'p', category: 'preservation', docType: 'preservation' }], 'dea6').examples, [], 'a letter is no example for a DEA-6');
});

test('old templates and their Word copies move into the folders, checked, nothing lost', async () => {
  globalThis.location = new URL('http://127.0.0.1:8517/');
  load('js/checker/nlp.js', 'js/drafts/draft-core.js', 'js/casefiles.js', 'js/fs.js', 'js/helper-fs.js', 'js/operation.js', 'js/vault.js');
  const Vault = get('Vault'); const FS = get('FS');
  const ssd = new MemDirectoryHandle('V');
  await Vault.load(await Vault.create(ssd));
  const folderOf = (name) => L.category(L.guessCategory(name) || 'other').folder;
  assert.strictEqual(await Vault.adoptTemplates(folderOf), 0, 'nothing to move in a new vault');
  await Vault.saveTemplate('Residence warrant.md', '# Residence\n\nCase {{case.number}}');
  await Vault.saveTemplate('My form.md', '# My form é');
  const dir = await (await ssd.getDirectoryHandle('CaseVault-Data')).getDirectoryHandle('templates');
  await FS.writeData(await dir.getDirectoryHandle('word', { create: true }), 'My form.docx', new Blob([new Uint8Array([80, 75, 3, 4, 255])]));
  assert.deepStrictEqual(await Promise.all([Vault.adoptTemplates(folderOf), Vault.adoptTemplates(folderOf)]), [3, 0], 'two screens at once move them once');
  assert.deepStrictEqual((await Vault.listLibrary()).map((f) => f.path), ['House Warrant/Residence warrant.md', 'Other/My form.docx', 'Other/My form.md']);
  assert.strictEqual(await (await Vault.readLibraryFile('Other/My form.md')).text(), '# My form é');
  assert.deepStrictEqual(await Vault.listTemplates(), []);
  Vault.close();
});

test('one section in Settings; the AI still gets examples with names swapped', () => {
  const ui = read('js/library-ui.js');
  assert.match(ui, /h\('h3', \{\}, 'Templates'\)/);
  assert.doesNotMatch(read('js/app.js'), /templateSettings/);
  assert.match(read('js/drafts/drafts-ui.js'), /\{ scrub: true \}/);
  assert.match(ui, /role === 'example'\)\.map\(\(i\) => i\.path\), null, \{ scrub: true \}/);
  assert.match(read('js/vault.js'), /const APP_VERSION = '1\.198\.0'/);
  assert.match(read('sw.js'), /const VERSION = '1\.198\.0'/);
});
