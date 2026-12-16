// v1.188: the Library as folders with files opened as saved, the examples by type as one list.
// (Templates From the Library and Edit in Word went in v1.198: see v1198.test.js.)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('the Library: folders, files opened as saved, the examples by type as one list', () => {
  const src = read('js/library-ui.js');
  assert.match(src, /class: 'lib-folder-head'/);
  assert.match(src, /ui\.previewFile\(\{ readFile: \(\) => Vault\.readLibraryFile\(it\.path\), where: 'library', formatted: true/);
  assert.match(src, /select', \{ class: 'lib-type-filter'/);
  assert.doesNotMatch(src, /class: `lib-cov/);
});

test('the helper still opens only mail drafts', () => {
  assert.match(read('tools/casevault-helper/casevault-helper.ps1'), /\$rel -notmatch '\^\(cases\|archive\)\/\[\^\/\]\+\/files\/Email\/\[\^\/\]\+\\\.eml\$'/);
  assert.doesNotMatch(read('js/drafts/drafts-ui.js'), /HelperFS\.openFile/);
});
