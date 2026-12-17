// v1.200: Narrative Helper: Summarize a Report and Combine Reports. The AI is played by small fakes,
// also ones that misbehave: what they invent or leave out must not reach the summary unnoticed.
// Made-up content only.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const R = require('../js/drafts/report-summary.js');

const REP1 = `Report No: 24-0101
Prepared by: TFO Sam Example

On March 4, 2026, at 1415 hours, I met with CS-1 at a predetermined location. I searched CS-1 and found no contraband. I drove to the area and parked. John Roe sold CS-1 3.5 grams of suspect cocaine for $200 at 100 Example Street. The suspect cocaine was inventoried as Exhibit 1.`;
const REP2 = `Report No: 24-0102
Prepared by: Det. Pat Poe

On 03/04/2026 at 2:45 p.m., John Roe sold CS-1 3.5 grams of suspect cocaine for $200 at 100 Example Street. On March 9, 2026, Detective Poe obtained a search warrant for 100 Example Street. A briefing was held.`;
const REPS = [{ text: REP1, number: '24-0101', author: 'TFO Sam Example' }, { text: REP2, number: '24-0102', author: 'Det. Pat Poe' }];

/** A model that reads well: an action for each sentence with a verb, the way it is asked. */
const reader = (extra = () => null) => async (messages) => {
  const user = messages[1].content;
  const part = user.split(/\n?(?:REPORT|THE PART THEY COME FROM)\n/).pop();
  const only = /List only the actions/.test(user) ? [...user.split('THE PART')[0].matchAll(/^- (.*)$/gm)].map((m) => m[1]) : null;
  const actions = [];
  for (const s of only || R.sentences(part)) {
    if (/^(?:Report No|Prepared by)/.test(s)) continue;
    const x = extra(s, !!only); if (x === false) continue;
    const t = R.timesIn(s)[0] || '';
    const bare = s.replace(/^On [^,]+(?:, 2026)?,? ?(?:at [\d: ]+(?:hours|p\.m\.))?, /, '');
    const actor = /^I\b/.test(bare) ? 'I' : /^John Roe/.test(bare) ? 'John Roe' : /^Detective Poe/.test(bare) ? 'Detective Poe' : 'unknown';
    actions.push({ quote: s, date: R.isoDate(s), time: t, actor, action: bare, kind: /parked|briefing/.test(s) ? 'routine' : 'key', ...(x || {}) });
  }
  return { actions };
};
const lines = (messages) => [...messages[1].content.matchAll(/^\d+\. DATE: (.*?) \| WHO: (.*?) \| DID: (.*?)(?: \| SOURCE: (.*))?$/gm)].map((m) => ({ when: m[1], who: m[2], did: m[3], src: m[4] }));
/** A model that writes well. */
const writer = async (messages) => lines(messages).map((l) => `On ${l.when}, ${/CONFIRM: who/.test(l.who) ? l.did.replace(/\.$/, ` by ${l.who}.`) : l.did}`.replace(/\.$/, l.src ? ` (${l.src}).` : '.')).join('\n\n');

test('what a report says about itself', () => {
  assert.deepStrictEqual(R.reportHeader('Case Report #: RD-1234\nReporting Officer: PO Jane Roe\nReport Date: 3/5/26'), { number: 'RD-1234', author: 'PO Jane Roe', date: '2026-03-05' });
  assert.strictEqual(R.reportHeader('I, TFO Sam Example, being duly sworn').author, 'TFO Sam Example');
  assert.deepStrictEqual(R.reportHeader('The report was read by the officer.'), { number: '', author: '', date: '' });
});

test('sentences: abbreviations, p.m. and lines broken by a PDF', () => {
  assert.deepStrictEqual(R.sentences('On 3/4/26 at 2:15 p.m. Officer J. Roe met Det. Poe. He left at 3 p.m. The car drove off.'), ['On 3/4/26 at 2:15 p.m. Officer J. Roe met Det. Poe.', 'He left at 3 p.m.', 'The car drove off.']);
  assert.strictEqual(R.sentences('Officers watched the front door of the building for two\nhours and saw nobody.').length, 1);
});

test('nobody named as doing it', () => {
  assert.strictEqual(R.noActor('A search was conducted. Narcotics were then recovered from the bedroom.').length, 2);
  assert.deepStrictEqual(R.noActor('TFO Roe searched the room. Cocaine was recovered by TFO Roe. The car was parked outside. The house was located at 5 Elm. The phone was registered to Roe. He said "I was told."'), []);
  assert.strictEqual(R.noActor('The car was stopped by the side of the road.').length, 1, '"by" a place is nobody');
  assert.strictEqual(R.noActor('The money was counted by hand using a machine.').length, 0);
  assert.strictEqual(R.noActor('The package was sent by mail.').length, 1);
});

test('what the AI read is checked against the report', () => {
  const source = 'On March 4, 2026, I searched the bedroom. Cocaine was found. "I sold it," Roe told me.';
  const { actions, dropped } = R.parseActions({ actions: [
    { quote: 'I searched the bedroom.', date: '2026-03-04', time: '09:30', actor: 'I', action: 'I searched the bedroom.', kind: 'key' },
    { quote: 'Cocaine was found.', date: '2026-07-01', time: '', actor: 'Officer Smith', action: 'Officer Smith found 5 grams of cocaine.', kind: 'routine' },
    { quote: 'Roe ran away from the house.', date: '', time: '', actor: 'Roe', action: 'Roe ran away.', kind: 'key' },
    { quote: '"I sold it," Roe told me.', date: '', time: '', actor: 'Roe', action: '"I sold it," Roe told me.', kind: 'routine' },
  ] }, { source, author: 'TFO Sam Example' });
  assert.strictEqual(dropped, 1, 'a sentence that is not in the report');
  assert.strictEqual(actions[0].actor, 'TFO Sam Example');
  assert.strictEqual(actions[0].action, 'TFO Sam Example searched the bedroom.');
  assert.strictEqual(actions[0].time, '', 'a time the report does not have');
  assert.deepStrictEqual([actions[1].actor, actions[1].action, actions[1].date], [R.UNKNOWN, 'Cocaine was found.', '2026-03-04'], 'an invented officer, amount and date are gone');
  assert.deepStrictEqual([actions[2].action, actions[2].kind], ['"I sold it," Roe told TFO Sam Example.', 'key'], 'quoted words stay; they always count as key');
});

test('two reports: one list in time order, the same action once, a different time shown', async () => {
  const got = await R.readReports(REPS, { json: reader() });
  assert.strictEqual(got.dropped, 0);
  const { items, conflicts } = R.merge(got.perReport);
  assert.strictEqual(conflicts.length, 0, 'the first report has no time for the sale itself');
  const sale = items.filter((x) => /sold CS-1/.test(x.action));
  assert.deepStrictEqual([sale.length, sale[0].reports, sale[0].time], [1, [0, 1], '14:45'], 'told twice, written once, both credited');
  assert.deepStrictEqual(items.map((x) => x.date), [...items.map((x) => x.date)].sort());

  const other = R.merge((await R.readReports([REPS[0], { ...REPS[1], text: REP2.replace('3.5 grams', '2.5 grams') }], { json: reader() })).perReport);
  assert.deepStrictEqual(other.conflicts.map((c) => c.what), ['amount']);
  const [c] = other.conflicts;
  assert.match(R.settle(other.items, other.conflicts, new Map(), REPS).find((x) => x.id === c.b).action, /\[CONFIRM: 2\.5g, \$200 in Report 24-0102, 3\.5g, \$200 in Report 24-0101\]\.$/, 'not decided: marked in the text');
  assert.ok(!R.settle(other.items, other.conflicts, new Map([[c.id, 'a']]), REPS).some((x) => x.id === c.b));
  const both = R.settle(other.items, other.conflicts, new Map([[c.id, 'both']]), REPS);
  assert.ok(both.some((x) => x.id === c.b) && !both.some((x) => /CONFIRM: 2/.test(x.action)));
});

test('a different exhibit or address is a different action', () => {
  const a = (action, report) => ({ report, date: '2026-03-04', time: '', actor: 'TFO Roe', action, kind: 'key', quote: action, at: [0] });
  assert.strictEqual(R.merge([[a('TFO Roe recovered a black handgun as Exhibit 1.', 0)], [a('TFO Roe recovered a black handgun as Exhibit 2.', 1)]]).items.length, 2);
});

test('the whole run: third person, sources, what was cut', async () => {
  const got = await R.readReports(REPS, { json: reader() });
  const { items } = R.merge(got.perReport);
  const list = R.chosen(items, 'standard');
  const { text, plain } = await R.writeSummary(list, { reports: REPS, credit: true }, { text: writer });
  assert.strictEqual(plain, 0, text);
  assert.deepStrictEqual([R.noActor(text), R.selfIn(text)], [[], []], text);
  assert.match(text, /\(Report 24-0101; Report 24-0102\)/);
  assert.match(text, /Exhibit 1 by \[CONFIRM: who\]/);
  assert.deepStrictEqual(items.filter((x) => !list.includes(x)).map((x) => x.quote), ['I drove to the area and parked.', 'A briefing was held.']);
  assert.deepStrictEqual(got.missed.filter((m) => m.facts), []);
  // Every sentence of the reports is in the summary's list, or among what was cut.
  const n = REPS.reduce((k, r) => k + R.sentences(r.text).length, 0);
  assert.strictEqual(got.perReport.flat().length + got.missed.length, n - 2, 'all but the two short "Report No" lines');
});

test('a model that skips a fact is asked again; one that skips it twice: it is listed', async () => {
  let asked = 0;
  const once = await R.readReports(REPS, { json: reader((s, again) => { if (again) asked++; return /Exhibit 1/.test(s) && !again ? false : null; }) });
  assert.strictEqual(asked, 1);
  assert.ok(once.perReport[0].some((a) => /Exhibit 1/.test(a.action) && a.date === '2026-03-04'));
  const never = await R.readReports(REPS, { json: reader((s) => (/Exhibit 1/.test(s) ? false : null)) });
  assert.deepStrictEqual(never.missed.filter((m) => m.facts).map((m) => [m.report, /Exhibit 1/.test(m.text)]), [[0, true]]);
  const broken = await R.readReports(REPS, { json: async () => ({}) });
  assert.ok(broken.perReport.every((l) => !l.length) && broken.missed.length > 5);
});

test('a writer that changes, adds or leaves out a fact never gets through', async () => {
  const { items } = R.merge((await R.readReports(REPS, { json: reader() })).perReport);
  const list = R.chosen(items, 'standard');
  const bad = {
    'another weight': async (m) => (await writer(m)).replace(/3\.5 grams/g, '35 grams'),
    'an invented person': async (m) => `${await writer(m)} Officer Max Invented was present.`,
    'left out': async (m) => (await writer(m)).split('\n\n').slice(1).join('\n\n'),
    'first person': async (m) => `${await writer(m)} I then left.`,
    'passive': async (m) => `${await writer(m)} A search was conducted.`,
    'nothing': async () => '',
    'the example\'s placeholder': async (m) => `${await writer(m)} Then [NAME_1] spoke.`,
  };
  for (const [what, text] of Object.entries(bad)) {
    const got = await R.writeSummary(list, { reports: REPS, credit: true }, { text });
    assert.ok(got.plain > 0, what);
    assert.doesNotMatch(got.text, /35 grams|Invented|I then|conducted|NAME_1/, what);
    for (const a of list) assert.ok(got.text.includes(a.action.replace(/\.$/, '').slice(0, 40)), `${what}: ${a.action}`);
    assert.deepStrictEqual([R.noActor(got.text), R.selfIn(got.text)], [[], []], `${what}: ${got.text}`);
  }
  // Corrected the second time: the AI's own words are used.
  let n = 0;
  const second = await R.writeSummary(list, { reports: REPS, credit: true }, { text: async (m) => (n++ === 0 ? 'I forgot.' : writer(m)) });
  assert.deepStrictEqual([second.plain, n], [0, 2]);
});

test('lengths, and putting something back at its date', () => {
  const a = (id, action, kind = 'key') => ({ id, action, quote: action, kind });
  const items = [a(1, 'TFO Roe recovered cocaine.'), a(2, 'TFO Roe saw the car.'), a(3, 'TFO Roe drove.', 'routine')];
  assert.deepStrictEqual(['short', 'standard', 'detailed'].map((l) => R.chosen(items, l).map((x) => x.id)), [[1], [1, 2], [1, 2, 3]]);
  assert.deepStrictEqual(R.chosen(items, 'short', new Map([[3, true], [1, false]])).map((x) => x.id), [3]);
  const text = 'On March 4, 2026, A.\n\nOn March 9, 2026, B.';
  assert.strictEqual(R.putIn(text, 'X.', '2026-03-04'), 'On March 4, 2026, A. X.\n\nOn March 9, 2026, B.');
  assert.strictEqual(R.putIn(text, 'X.', '2026-03-06'), 'On March 4, 2026, A.\n\nX.\n\nOn March 9, 2026, B.');
  assert.strictEqual(R.putIn(text, 'X.', ''), `${text}\n\nX.`);
});

test('a long text never outgrows the AI: small parts, whatever the length', () => {
  const C = require('../js/checker/ai.js');
  const long = Array.from({ length: 900 }, (_, i) => `TFO Example saw vehicle number ${i} pass the corner of the street.`).join(' ');
  const parts = R.chunks(long);
  assert.ok(parts.length > 15);
  for (const p of parts) assert.ok(R.readMessages(p, { author: 'TFO Example' }).reduce((n, m) => n + C.tokensOf(m.content), 0) < 1900);
  const list = Array.from({ length: 60 }, (_, i) => ({ id: i, date: '2026-03-04', time: '', actor: 'TFO Example', action: 'TFO Example saw a vehicle pass the corner of the street and stop.', kind: 'key', reports: [0] }));
  for (const b of R.batches(list)) assert.ok(R.writeMessages(b, { credit: true, reports: REPS, style: 'x'.repeat(2200) }).reduce((n, m) => n + C.tokensOf(m.content), 0) < 2600);
  assert.strictEqual(R.batches(list).flat().length, 60);
});

test('an example gives its tone: the paragraphs that tell what happened, not the boilerplate', () => {
  const boiler = 'Your affiant is hereby requesting the following records pursuant to the statute, whereas the court shall command the provider to produce the following records and information.';
  const story = 'On a date in March, the investigator reviewed the account and observed a video. The subject posted the video and stated that the item was for sale, and the investigator identified the subject.';
  assert.strictEqual(R.styleSample(`${boiler}\n\n${story}\n\n${boiler}`, 220), story);
});

test('the version; its code is cached for offline use', () => {
  const read = (f) => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  assert.match(read('js/vault.js'), /const APP_VERSION = '1\.200\.0'/);
  assert.match(read('sw.js'), /const VERSION = '1\.200\.0'/);
  assert.match(read('sw.js'), /'\.\/js\/drafts\/report-summary\.js'/);
});
