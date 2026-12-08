// v1.193: the Narrative Helper side by side: the pieces of the text on the left, the polish prompt
// (affidavit rules for probable cause), and what the polished version left out. Synthetic data only.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/drafts/copilot.js');

test('the pieces of the text on the left: a line of --- between them', () => {
  assert.deepStrictEqual(C.polishPieces('One.\n---\nTwo.\n\n***\nThree.'), ['One.', 'Two.', 'Three.']);
  assert.deepStrictEqual(C.polishPieces('Just one, with a - dash.'), ['Just one, with a - dash.']);
  assert.deepStrictEqual(C.polishPieces('  '), []);
});

test('several pieces are made one; the affidavit rules keep what probable cause needs', () => {
  const [sys, user] = C.polishMessages({ text: 'A.\n---\nB.', instruction: 'Cut the fat.', affidavit: true, kind: 'Search Warrant: Residence' });
  assert.match(sys.content, /TEXT has 2 pieces/);
  assert.match(sys.content, /KEEP every fact that supports probable cause/);
  assert.match(sys.content, /nexus/);
  assert.match(sys.content, /CUT: repetition/);
  assert.match(sys.content, /NEVER drop a name, date, time, address, amount, weight/);
  assert.match(sys.content, /It is for: Search Warrant: Residence/);
  assert.match(user.content, /INSTRUCTION\nCut the fat\.\n\nTEXT\nPIECE 1\nA\.\n\nPIECE 2\nB\./);
  const plain = C.polishMessages({ text: 'A.', instruction: 'Polish.' })[0].content;
  assert.doesNotMatch(plain, /probable cause|PIECE/);
});

test('the modes: Polish, Combine Into One, the affidavit mode and the rest', () => {
  assert.deepStrictEqual(C.POLISH_MODES.map((m) => m.label), ['Polish', 'Combine Into One', 'Affidavit: Cut the Fat, Keep the PC', 'Write From Notes', 'Tighten', 'Grammar Only']);
  assert.ok(C.POLISH_MODES.find((m) => m.id === 'affidavit').affidavit);
});

test('what the polished version left out: names, dates, times, amounts, weights (written another way is kept)', () => {
  const src = 'On 03/14/2026 at 1430 hours John Roe sold 3.5 grams of cocaine for $200.';
  assert.deepStrictEqual(C.droppedFacts(src, 'On March 14, 2026, at 2:30 p.m., John Roe sold 3.5 grams of cocaine for $200.'), []);
  assert.deepStrictEqual(C.droppedFacts(src, 'John Roe sold cocaine.'), ['03/14/2026', '1430 hours', '3.5 grams', '$200']);
});
