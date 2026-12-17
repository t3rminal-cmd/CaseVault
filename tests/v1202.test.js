'use strict';
// v1.202: Move or Close Cases. The box itself is checked in tests/e2e/v1202.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('several cases are moved one after another, and a case in another Mission is taken out first', () => {
  const src = read('js/app.js');
  const fn = src.slice(src.indexOf('async function moveCases('), src.indexOf('async function moveCasesDialog('));
  assert.ok(fn.indexOf('Vault.unlinkCase') > 0 && fn.indexOf('Vault.unlinkCase') < fn.indexOf('Vault.assignCase'));
  assert.match(fn, /isDisconnectError/);
  assert.doesNotMatch(fn, /Promise\.all/);
});

test('the version is the same everywhere', () => {
  assert.match(read('js/vault.js'), /APP_VERSION = '1\.202\.0'/);
  assert.match(read('sw.js'), /VERSION = '1\.202\.0'/);
});
