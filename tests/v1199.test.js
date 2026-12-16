// v1.199: the Word and PDF files in Other Files are go-bys for Draft with AI, read where they are;
// what a signed document is, from its text; deleted files leave no text behind. Made-up content only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const L = require('../js/library.js');
const { load, get } = require('./helpers/load-app.js');
const { MemDirectoryHandle } = require('./helpers/mem-fs.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('what a signed document is, from its first page', () => {
  const cases = {
    'STATE OF ILLINOIS ... GRAND JURY SUBPOENA DUCES TECUM to Example Wireless': 'subpoena',
    'Re: Preservation Request pursuant to 18 U.S.C. 2703(f)': 'preservation',
    'U.S. Department of Justice Drug Enforcement Administration REPORT OF INVESTIGATION Page 1 of 4': 'dea6',
    'REPORT OF DRUG PROPERTY COLLECTED, PURCHASED OR SEIZED': 'dea7',
    'IN THE CIRCUIT COURT ... SEARCH WARRANT to all peace officers': 'warrant',
    'I, Officer Example, being duly sworn, depose and state': 'affidavit',
    'Course outline for week one': 'any' };
  for (const [text, want] of Object.entries(cases)) assert.strictEqual(L.guessFromText(text), want, text);
});

test('Draft with AI: go-bys that were read come first, newest first; one with no text never', () => {
  const it = (p, o) => ({ path: p, category: 'other', docType: 'subpoena', ...o });
  const items = [it('mine.docx'), it('old', { source: 'other', ready: true, modified: 1 }), it('new', { source: 'other', ready: true, modified: 9 }),
    it('scan', { source: 'other', ready: true, empty: true, modified: 99 }), it('unread', { source: 'other', modified: 50 })];
  assert.deepStrictEqual(L.pickForDraft(items, 'subpoena').examples, ['new', 'old', 'mine.docx']);
  assert.deepStrictEqual(L.pickForDraft(items, 'subpoena', 9).examples, ['new', 'old', 'mine.docx', 'unread']);
  // A house warrant still learns from house warrants first, even past a go-by marked Affidavit.
  const w = [{ path: 'aff', category: 'other', docType: 'affidavit', source: 'other', ready: true }, { path: 'house', category: 'house', docType: 'warrant' }];
  assert.deepStrictEqual(L.pickForDraft(w, 'affidavit', 1, 'residence').examples, ['house']);
});

test('a deleted file\'s text goes with it; quick report versions keep their own names', async () => {
  globalThis.location = new URL('http://127.0.0.1:8517/');
  load('js/checker/nlp.js', 'js/drafts/draft-core.js', 'js/casefiles.js', 'js/fs.js', 'js/helper-fs.js', 'js/operation.js', 'js/vault.js');
  const Vault = get('Vault');
  await Vault.load(await Vault.create(new MemDirectoryHandle('V')));
  const base = await Vault.addShared('other', 'DEA Files', new File(['%PDF-'], 'Signed.pdf'));
  const f = await Vault.readShared('other', 'DEA Files', base);
  await Vault.writeLibraryText('@other/DEA Files/Signed.pdf', f.size, f.lastModified, 'its text');
  assert.strictEqual(await Vault.readLibraryText('@other/DEA Files/Signed.pdf', f.size, f.lastModified), 'its text');
  await Vault.deleteShared('other', 'DEA Files', base);
  assert.strictEqual(await Vault.readLibraryText('@other/DEA Files/Signed.pdf', f.size, f.lastModified), null);
  const p = await Vault.saveLibraryFile('Other', 'A.docx', new File(['x'], 'A.docx'));
  const g = await Vault.readLibraryFile(p);
  await Vault.writeLibraryText(p, g.size, g.lastModified, 'kept');
  await Vault.deleteLibraryFile(p);
  assert.strictEqual(await Vault.readLibraryText(p, g.size, g.lastModified), null);

  const c = await Vault.createCase({ title: 'Example', number: 'EX-1' });
  const real = Date.now; const RealDate = Date;
  globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [1800000000000])); } static now() { return 1800000000000; } };
  try {
    for (const t of ['one', 'two', 'three', 'four']) { await Vault.saveDraft(c.id, 'r', { title: 'R', type: 'other' }, t); await Vault.deleteDraft(c.id, 'r'); }
  } finally { globalThis.Date = RealDate; assert.strictEqual(Date.now, real); }
  assert.strictEqual((await Vault.listDraftVersions(c.id, 'r')).length, 4, 'four versions in one millisecond');
  Vault.close();
});

test('the version, and names still swapped before the AI reads a go-by', () => {
  assert.match(read('js/vault.js'), /const APP_VERSION = '1\.199\.0'/);
  assert.match(read('sw.js'), /const VERSION = '1\.199\.0'/);
  assert.match(read('js/library-ui.js'), /CVPii\.redact\(x\.text, root\.CVPii\.scan\(x\.text, \{ known: termsFor\(ex\[x\.doc\]\.text\) \}\)\)/);
  assert.match(read('js/drafts/drafts-ui.js'), /\{ scrub: true \}/);
});
