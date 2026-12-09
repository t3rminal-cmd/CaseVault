// v1.194: the Narrative Helper keeps the length: readable paragraphs in time order with every fact,
// a floor on how short it may come out, a context window big enough for the text and its answer,
// and one more pass when it comes out too short. Synthetic data only.
const test = require('node:test');
const assert = require('node:assert');
const C = require('../js/drafts/copilot.js');

const NOTES = Array.from({ length: 20 }, (_, i) => `Note ${i + 1}: John Roe was at 100 Example Street.`).join('\n'); // 180 words

test('how long the result should be, by mode', () => {
  assert.deepStrictEqual(C.polishLength(NOTES, 'polish'), { words: 180, min: 153, about: 180 });
  assert.deepStrictEqual(C.polishLength(NOTES, 'notes'), { words: 180, min: 180, about: 252 });
  assert.strictEqual(C.polishLength(NOTES, 'affidavit').min, 90);
  assert.strictEqual(C.polishLength(NOTES, 'tighten').min, 0);
  // A typed instruction: the Polish length, unless it asks to shorten.
  assert.strictEqual(C.polishLength(NOTES, '', 'Make it read better.').min, 153);
  assert.strictEqual(C.polishLength(NOTES, '', 'Cut out the fat.').min, 0);
  // A line or two: no floor.
  assert.strictEqual(C.polishLength('John Roe sold cocaine.', 'polish').min, 0);
});

test('the prompt asks for paragraphs in time order, and the length', () => {
  const length = C.polishLength(NOTES, 'polish');
  const sys = C.polishMessages({ text: NOTES, instruction: C.POLISH_MODES[0].prompt, length })[0].content;
  assert.match(sys, /readable paragraphs of full sentences/);
  assert.match(sys, /chronological order/);
  assert.match(sys, /LENGTH: TEXT is 180 words\. Write about 180 words and never fewer than 153/);
  assert.match(C.POLISH_MODES[0].prompt, /Do not summarize or shorten/);
  const grammar = C.polishMessages({ text: NOTES, instruction: C.POLISH_MODES.find((m) => m.id === 'grammar').prompt })[0].content;
  assert.doesNotMatch(grammar, /readable paragraphs/);
  assert.doesNotMatch(C.polishMessages({ text: NOTES, instruction: 'x', affidavit: true })[0].content, /readable paragraphs of full/);
});

test('the context window fits the text and a full answer; the case material is cut to fit', () => {
  const short = C.polishMessages({ text: NOTES, instruction: 'x' });
  assert.strictEqual(C.polishCtx(short, 180, 4096), 4096);
  const long = Array.from({ length: 300 }, () => 'John Roe walked to 100 Example Street and knocked.').join(' '); // 2,700 words
  const msgs = C.polishMessages({ text: long, instruction: 'x' });
  const ctx = C.polishCtx(msgs, C.wordCount(long), 4096);
  assert.ok(ctx > 8192 && ctx <= 16384 && ctx % 2048 === 0, String(ctx));
  assert.strictEqual(C.polishCtx(msgs, 100000, 4096), 16384);
  assert.strictEqual(C.fitMaterial('Case facts.', NOTES), 'Case facts.');
  const big = 'x'.repeat(100000);
  const fit = C.fitMaterial(big, long);
  assert.ok(fit.length < big.length && /…$/.test(fit));
});

test('too short: one more pass asks for all of it', () => {
  const length = C.polishLength(NOTES, 'polish');
  const msgs = C.polishMessages({ text: NOTES, instruction: 'x', length });
  const more = C.fullerMessages(msgs, 'John Roe was there.', length);
  assert.strictEqual(more.length, 4);
  assert.deepStrictEqual(more[2], { role: 'assistant', content: 'John Roe was there.' });
  assert.match(more[3].content, /too short: 4 words, and TEXT is 180/);
  assert.match(more[3].content, /about 180 words and no fewer than 153/);
});

test('Apt in the notes, Apartment in the polished text: not left out', () => {
  assert.deepStrictEqual(C.droppedFacts('CS-1 went to 100 Example Street Apt 2.', 'CS-1 went to 100 Example Street, Apartment 2.'), []);
  assert.deepStrictEqual(C.droppedFacts('John Roe lives on Example Ave.', 'John Roe lives on Example Avenue.'), []);
  assert.deepStrictEqual(C.droppedFacts('John Roe met Mary Doe.', 'John Roe met someone.'), ['Mary Doe']);
});
