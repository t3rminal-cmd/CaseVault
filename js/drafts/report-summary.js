/* CaseVault — report summaries (v1.200): one or several reports pasted in, one summary out, in time
 * order, in the third person, with somebody named for every action. The Narrative Helper's
 * Summarize a Report and Combine Reports use it (js/drafts/narrative-helper.js).
 *
 * The AI does two small jobs and CaseVault checks both:
 *   1. read: a few paragraphs at a time, it lists the actions (who, what, when, where) with the
 *      sentence each comes from. One whose sentence isn't in the report is dropped; a date, time or
 *      person the report doesn't have is taken off.
 *   2. CaseVault (no AI) sorts them by date and time, makes the same action told in two reports one,
 *      and finds where two reports disagree.
 *   3. write: a few dates at a time, it turns the list into paragraphs. A part that leaves out an action
 *      or adds a fact is asked for again, and then written from the list as it is.
 * Every sentence of the reports ends up in the summary or in the list of what was cut.
 *
 * Plain logic, no DOM: the tests run it under Node.
 */
'use strict';

(function (root) {
  const C = typeof module !== 'undefined' && module.exports ? require('./copilot.js') : root.CVCopilot;
  const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const squash = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();
  const UNKNOWN = '[CONFIRM: who]';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DATE_TEXT = `(?:\\d{4}-\\d{1,2}-\\d{1,2}|\\d{1,2}[/-]\\d{1,2}[/-](?:\\d{4}|\\d{2})|(?:${MONTHS.join('|')}|${MONTHS.map((m) => m.slice(0, 3)).join('|')})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})`;

  /* ---------------- dates and times ---------------- */
  const pad = (n) => String(n).padStart(2, '0');
  /** A date as written -> YYYY-MM-DD, or ''. */
  function isoDate(text) {
    const t = clean(text);
    const ok = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${pad(m)}-${pad(d)}` : '');
    let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t);
    if (m) return ok(Number(m[1]), Number(m[2]), Number(m[3]));
    m = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})\b/.exec(t);
    if (m) return ok(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), Number(m[1]), Number(m[2]));
    m = new RegExp(`\\b(${MONTHS.map((x) => x.slice(0, 3)).join('|')})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i').exec(t);
    if (m) return ok(Number(m[3]), MONTHS.findIndex((x) => x.slice(0, 3).toLowerCase() === m[1].toLowerCase()) + 1, Number(m[2]));
    return '';
  }
  /** The report has this day: with any year style, or the month and day alone. */
  function hasDate(iso, source) {
    if (!iso) return false;
    const src = String(source || '');
    for (const m of src.matchAll(new RegExp(DATE_TEXT, 'gi'))) if (isoDate(m[0]) === iso) return true;
    const [, mo, d] = iso.split('-').map(Number);
    const name = MONTHS[mo - 1];
    return new RegExp(`\\b(?:${name}|${name.slice(0, 3)}\\.?)\\s+${d}(?:st|nd|rd|th)?\\b(?!,?\\s+\\d{4})`, 'i').test(src) || new RegExp(`(?<![\\d/])0?${mo}/0?${d}(?![\\d/])`).test(src);
  }
  const TIME = /\b(\d{1,2}):(\d{2})\s*(?:([ap])\.?\s?m\b\.?)?|\b([01]\d|2[0-3])([0-5]\d)\s*(?:hours|hrs|h)\b|\b(\d{1,2})\s*([ap])\.?\s?m\b\.?/gi;
  function timesIn(text) {
    return [...String(text || '').matchAll(TIME)].map((m) => {
      let h = Number(m[1] || m[4] || m[6]); const min = m[2] || m[5] || '00'; const ap = (m[3] || m[7] || '').toLowerCase();
      if (ap === 'p' && h < 12) h += 12;
      if (ap === 'a' && h === 12) h = 0;
      return h < 24 ? `${pad(h)}:${min}` : '';
    }).filter(Boolean);
  }
  const fmtDate = (iso) => { const [y, m, d] = String(iso).split('-').map(Number); return y ? `${MONTHS[m - 1]} ${d}, ${y}` : ''; };
  const fmtTime = (t) => { const [h, m] = String(t).split(':').map(Number); return Number.isNaN(h) || m == null ? '' : `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'a.m.' : 'p.m.'}`; };

  /* ---------------- the report ---------------- */
  /** What the report says about itself: { number, author, date } ('' where it doesn't). */
  function reportHeader(text) {
    const t = String(text || '').slice(0, 4000);
    const num = /\b(?:report|supplement(?:al|ary)?(?:\s+report)?|case(?:\s+report)?|incident|file|event|R\.?D\.?)\s*(?:no\.?|number|num\.?|#)\s*[:#]?\s*([A-Z0-9][A-Z0-9./-]{1,24})/i.exec(t);
    const person = "((?:(?:SA|TFO|GS|RAC|ASAC|PO|P\\.O\\.|Ofc\\.?|Officer|Detective|Det\\.?|Sgt\\.?|Sergeant|Lt\\.?|Lieutenant|Agent|Special Agent|Task Force Officer|Inspector|Postal Inspector|Investigator)\\s+)?[A-Z][A-Za-z'’-]+(?:[ \\t]+[A-Z]\\.)?(?:[ \\t]+[A-Z][A-Za-z'’-]+){0,2})";
    const by = new RegExp(`\\b(?:[Pp]repared|[Ss]ubmitted|[Ww]ritten|[Aa]uthored|PREPARED|SUBMITTED)\\s+(?:by|BY)\\s*:?\\s*${person}`).exec(t)
      || new RegExp(`\\b(?:[Rr]eporting|REPORTING)\\s+(?:[Oo]fficer|[Aa]gent|[Dd]etective|OFFICER|AGENT)\\s*:\\s*${person}`).exec(t)
      || new RegExp(`\\bI,\\s+${person}\\s*,`).exec(t);
    const on = new RegExp(`\\b(?:date\\s+(?:prepared|of\\s+report|submitted|written)|report\\s+date|prepared\\s+on)\\s*:?\\s*(${DATE_TEXT})`, 'i').exec(t);
    return { number: num && /\d/.test(num[1]) ? num[1].replace(/[./-]+$/, '') : '', author: by ? clean(by[1]) : '', date: on ? isoDate(on[1]) : '' };
  }
  /** The report speaks of its writer as "I", "this officer", "R/O"… */
  const SELF = /\b(?:I|me|my|we|us|our|R\/O|A\/O|this (?:officer|agent|detective|investigator|writer)|the undersigned|reporting (?:officer|agent|detective)|your affiant|affiant)\b/;
  const firstPerson = (text) => SELF.test(String(text || '').replace(/"[^"]*"|“[^”]*”/g, ''));
  const isSelf = (actor) => new RegExp(`^(?:the )?(?:I|me|we|R/O|A/O|this (?:officer|agent|detective|investigator|writer)|undersigned|reporting (?:officer|agent|detective)|your affiant|affiant|writer|author)$`, 'i').test(clean(actor));

  const ABBR = /(?:\b(?:Mr|Mrs|Ms|Dr|Jr|Sr|St|Ave|Blvd|Rd|Apt|No|Nos|Ofc|Off|Det|Sgt|Lt|Capt|Cmdr|Insp|Inv|Dep|Agt|approx|vs|Inc|Co|Corp|Dept|Ste|Bldg|lbs?|oz|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)|\b[A-Z]|\b[ap]\.m|\bU\.S|\bi\.e|\be\.g)\.$/;
  /** Text copied from a PDF breaks its lines in the middle of sentences: those are joined again. */
  const unwrap = (text) => String(text || '').replace(/\r\n?/g, '\n').replace(/([^\n]{45,})\n(?=[^\n])/g, (all, line) => (/[.:!?]["”')\]]?\s*$/.test(line) ? all : `${line} `))
    .replace(/([a-z,;])[ \t]*\n(?=[a-z])/g, '$1 ');
  /** The sentences of a text, in order (an abbreviation's period doesn't end one). */
  function sentences(text) {
    const out = [];
    for (const para of unwrap(text).split(/\n+/)) {
      let cur = '';
      const parts = para.split(/(?<=[.!?]["”')\]]?)\s+/).filter((p) => p.trim());
      parts.forEach((part, i) => {
        cur = cur ? `${cur} ${part}` : part;
        const next = parts[i + 1];
        if (next) {
          if (/^[a-z]/.test(next)) return;
          // "On March 4, 2026, at 2:15 p.m. Officer Roe…" goes on; "He left at 3 p.m. The car…" doesn't.
          const pm = /\b[ap]\.m\.$/i.test(cur);
          if (pm ? (/^(?:On|At|By|Around|About|Approximately|From|Between)\b/.test(cur.trim()) && C.wordCount(cur) <= 12) : ABBR.test(cur)) return;
        }
        if (clean(cur)) out.push(clean(cur));
        cur = '';
      });
      if (clean(cur)) out.push(clean(cur));
    }
    return out;
  }
  /** The report in parts of about this many words, cut between sentences. */
  function chunkSentences(text, max = 350) {
    const out = []; let cur = []; let n = 0;
    for (const s of sentences(text)) {
      const w = C.wordCount(s);
      if (n && n + w > max) { out.push(cur); cur = []; n = 0; }
      cur.push(s); n += w;
    }
    if (cur.length) out.push(cur);
    return out;
  }
  const chunks = (text, max) => chunkSentences(text, max).map((c) => c.join('\n\n')); // a heading stays its own line

  /* ---------------- 1. reading: the actions ---------------- */
  const ACTIONS_SCHEMA = {
    type: 'object',
    properties: { actions: { type: 'array', items: { type: 'object', properties: {
      quote: { type: 'string' }, date: { type: 'string' }, time: { type: 'string' }, actor: { type: 'string' }, action: { type: 'string' }, kind: { type: 'string', enum: ['key', 'routine'] },
    }, required: ['quote', 'date', 'time', 'actor', 'action', 'kind'] } } },
    required: ['actions'],
  };
  function readMessages(part, { author = '', date = '', missed = [] } = {}) {
    return [
      { role: 'system', content: [
        'You read part of a law-enforcement report and list every action in it, as JSON, in the order of the report.',
        '- One action for each thing that somebody did, said, saw, found or received, and each fact about a person, place, vehicle, phone or item.',
        '- quote: the sentence of the report it comes from, copied word for word.',
        '- date: as YYYY-MM-DD. "The same day" or no date: the date of the action before it. Empty if the report never gives one. time: HH:MM (24-hour), or empty.',
        `- actor: the person, agency, company or record that did it, as the report names it. ${author ? `The report was written by ${author}: "I", "we", "R/O", "this officer" and "your affiant" are ${author}.` : '"I" and "this officer" stay "I".'} If the report does not say who did it, write "unknown". Never guess.`,
        '- action: one full sentence in the third person, past tense, active voice, that starts with the actor. Never "I" or "we". Keep every name, address, amount, weight, exhibit number, plate, phone number and quoted words exactly as written. Do not put the date or the time in it.',
        '- When the report tells what happened in another case or report, or what another person said or did, the actor is that person, case or record.',
        '- kind: "key" when it matters to the investigation: surveillance, buys, what sources and witnesses said, arrests, searches, seizures, evidence, money, lab results, warrants, subpoenas, charges, and who or what people, vehicles, phones and places are. "routine" for briefings, radio traffic, driving to a place, paperwork, notifications and boilerplate.',
        '- Never add a fact that is not in the report.',
      ].join('\n') },
      { role: 'user', content: `${date ? `DATE OF THE ACTION BEFORE THIS PART: ${date}\n\n` : ''}${missed.length ? `List only the actions in these sentences, which were missed the first time:\n${missed.map((s) => `- ${s}`).join('\n')}\n\nTHE PART THEY COME FROM\n` : 'REPORT\n'}${part}` },
    ];
  }

  // Always kept, whatever the AI calls it: evidence, money, weights, legal steps, quoted words.
  const MUST = /\$\s?\d|\b\d+(?:\.\d+)?\s?(?:grams?|g|kg|kilograms?|ounces?|oz|pounds?|lbs?)\b|\b(?:exhibit|inventor(?:y|ied)|arrest(?:ed)?|seiz(?:ed|ure)|recover(?:ed)?|warrant|subpoena(?:ed)?|consent(?:ed)?|miranda|charged?|indict(?:ed|ment)|court order|lab(?:oratory)?|field[- ]test(?:ed)?|tested positive|purchased|bought|sold|controlled (?:buy|purchase)|firearm|handgun|pistol|rifle|confess(?:ed)?|admitted|identified|prosecutor|ASA|AUSA|judge)\b|["“]/i;
  const words = (t) => squash(t).split(' ').filter(Boolean);
  const inText = (needle, src) => ` ${src} `.includes(` ${needle} `);

  /** The sentences of the source an action's quote covers (indexes), [] when the quote isn't in it. */
  function quoteIndexes(quote, sents) {
    const q = squash(quote);
    if (q.length < 8) return [];
    const exact = sents.map((s, i) => [squash(s), i]).filter(([s]) => s && (inText(q, s) || (s.length > 12 && inText(s, q)))).map(([, i]) => i);
    if (!exact.length) return [];
    // All of the quote has to be in the report, not only a sentence of it.
    return inText(q, squash(sents.join(' '))) ? exact : [];
  }

  /**
   * The AI's answer, checked against the report. state: { date } carried from part to part.
   * -> { actions: [{ report, n, date, time, actor, action, kind, quote, at }], dropped: number }
   */
  function parseActions(raw, { source = '', sents = null, report = 0, author = '', state = {} } = {}) {
    let list = raw;
    if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch { list = null; } }
    list = list && Array.isArray(list.actions) ? list.actions : Array.isArray(list) ? list : [];
    const S = sents || sentences(source);
    const src = squash(source);
    const actions = []; let dropped = 0;
    for (const x of list) {
      const quote = clean(x && x.quote);
      const at = quoteIndexes(quote, S);
      let action = clean(x && x.action);
      if (!at.length || !action) { dropped++; continue; }
      let date = isoDate(x.date);
      if (date && !hasDate(date, source) && date !== state.date) date = '';
      if (date) state.date = date; else date = state.date || '';
      const near = timesIn(at.map((i) => S[i]).join(' '));
      const time = timesIn(x.time).find((t) => near.includes(t)) || (near.length === 1 && !clean(x.time) ? near[0] : '');
      let actor = clean(x.actor);
      if (isSelf(actor)) actor = author || UNKNOWN;
      else if (!actor || /^(?:unknown|unnamed|n\/?a|none|not (?:stated|named|specified)|someone|unspecified)$/i.test(actor)) actor = UNKNOWN;
      else if (author && squash(author) === squash(actor)) actor = author;
      else if (!words(actor).filter((w) => w.length > 2).every((w) => inText(w, src)) && !(author && words(actor).every((w) => inText(w, squash(author))))) actor = UNKNOWN;
      action = thirdPerson(action, author);
      if (!/[.!?]["”')\]]?$/.test(action)) action += '.';
      const said = at.map((i) => S[i]).join(' ');
      // A number, name or amount that its sentence and the report don't have: the report's own words instead.
      if (C.newFacts(action, source, author).length || numbersIn(action).some((n) => !numbersIn(`${source} ${author}`).includes(n))) action = thirdPerson(said, author);
      actions.push({ report, n: 0, date, time, actor, action, kind: x.kind === 'routine' && !MUST.test(`${action} ${said}`) ? 'routine' : 'key', quote, at });
    }
    return { actions, dropped };
  }
  const numbersIn = (t) => [...String(t || '').matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => m[0].replace(/,/g, '').replace(/^0+(?=\d)/, ''));

  /** "I searched" -> "TFO Roe searched", outside quoted words. */
  function thirdPerson(text, author) {
    const who = author || UNKNOWN;
    return String(text || '').split(/("[^"]*"|“[^”]*”)/).map((p, i) => (i % 2 ? p : p
      .replace(/\bI,\s+/g, author ? '' : 'I, ')
      .replace(/\b(?:R\/O|A\/O|[Tt]his (?:officer|agent|detective|investigator|writer)|[Tt]he undersigned|(?:[Tt]he )?[Rr]eporting (?:officer|agent|detective)|[Yy]our [Aa]ffiant)\b/g, who)
      .replace(/\bI was\b/g, `${who} was`).replace(/\bI am\b/g, `${who} is`).replace(/\bI have\b/g, `${who} has`)
      .replace(/\bI\b(?!\.)/g, who).replace(/\bme\b/g, who).replace(/\bmy\b/gi, `${who}'s`))).join('');
  }

  /** The sentences no action came from. facts: it has something that has to be kept, so it is asked again. */
  function uncovered(sents, actions) {
    const used = new Set(actions.flatMap((a) => a.at));
    return sents.map((text, i) => ({ text, i, facts: MUST.test(text) || timesIn(text).length > 0 })).filter((s) => !used.has(s.i) && C.wordCount(s.text) >= 4);
  }

  /* ---------------- 2. one list, in time order ---------------- */
  const STOP = new Set('a an the and or of to in on at by for from with was were is are be been had has have that this it its his her their he she they who which as into then also about approximately'.split(' '));
  const stem = (w) => w.replace(/(?:ing|ed|es|s)$/, '');
  const content = (t) => new Set(words(t).filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+$/.test(w)).map(stem));
  function alike(a, b) {
    const A = content(a); const B = content(b);
    const small = Math.min(A.size, B.size);
    if (small < 3) return 0;
    return [...A].filter((w) => B.has(w)).length / small;
  }
  const surname = (n) => words(String(n).replace(/\[CONFIRM[^\]]*\]/g, '')).pop() || '';
  /** The measured facts of an action, to compare two tellings: amounts and weights. */
  const measures = (t) => [...String(t).matchAll(/\$\s?[\d,]+(?:\.\d+)?|\b\d+(?:\.\d+)?\s?(?:grams?|g|kg|kilograms?|ounces?|oz|pounds?|lbs?)\b/gi)].map((m) => m[0].toLowerCase().replace(/[\s,]/g, '').replace(/grams?$/, 'g').replace(/ounces?$/, 'oz').replace(/kilograms?$/, 'kg').replace(/(?:pounds?|lbs)$/, 'lb'));

  /**
   * All reports' actions as one list. The same action in two reports becomes one (both reports
   * credited). Where they give another time or amount, both stay and the pair is listed to choose.
   * -> { items: [action + { id, reports: [n], also: [action] }], conflicts: [{ id, a, b, what }] }
   */
  function merge(perReport) {
    const all = perReport.flat().map((a, i) => ({ ...a, id: i + 1, reports: [a.report], also: [] }));
    const items = []; const conflicts = [];
    for (const a of all) {
      let twin = null;
      for (const b of items) {
        if (b.date !== a.date || alike(a.action, b.action) < 0.65) continue;
        const sameWho = a.actor === UNKNOWN || b.actor === UNKNOWN || surname(a.actor) === surname(b.actor);
        if (!sameWho) continue;
        const ma = measures(a.action); const mb = measures(b.action);
        const other = (ma.length && mb.length && (ma.some((x) => !mb.includes(x)) && mb.some((x) => !ma.includes(x)))) ? 'amount' : (a.time && b.time && a.time !== b.time) ? 'time' : '';
        if (other) { if (!b.reports.includes(a.report)) conflicts.push({ id: `${b.id}-${a.id}`, a: b.id, b: a.id, what: other }); continue; }
        // Different numbers (an exhibit, an address, a plate) are different things.
        const na = numbersIn(a.action); const nb = numbersIn(b.action);
        if (na.some((x) => !nb.includes(x)) && nb.some((x) => !na.includes(x))) continue;
        twin = b; break;
      }
      if (!twin) { items.push(a); continue; }
      const fuller = C.wordCount(a.action) > C.wordCount(twin.action) ? a : twin;
      const rest = fuller === a ? { ...twin, also: [] } : a;
      Object.assign(twin, { action: fuller.action, quote: fuller.quote, actor: fuller.actor === UNKNOWN ? rest.actor : fuller.actor, time: twin.time || a.time, kind: twin.kind === 'key' || a.kind === 'key' ? 'key' : 'routine',
        reports: [...new Set([...twin.reports, a.report])], also: [...twin.also, { report: rest.report, action: rest.action, quote: rest.quote }] });
    }
    return { items: inOrder(items), conflicts: conflicts.filter((c) => items.some((x) => x.id === c.a) && items.some((x) => x.id === c.b)) };
  }
  /** By date, then time; one with no time stays after the action before it in its report; no date last. */
  function inOrder(items) {
    const last = new Map();
    const keyed = items.map((x) => {
      const k = `${x.report}|${x.date}`;
      if (x.time) last.set(k, x.time);
      return { x, t: x.time || last.get(k) || '' };
    });
    return keyed.sort((p, q) => (p.x.date || '9999').localeCompare(q.x.date || '9999') || p.t.localeCompare(q.t) || p.x.id - q.x.id).map((p) => p.x);
  }

  /** What a disagreement is about, in words: "2:45 p.m. here, 2:15 p.m. in Report 1". */
  const sideOf = (a, what) => (what === 'time' ? fmtTime(a.time) : measures(a.action).join(', '));
  /** The list with your choices: "a" or "b" leaves the other one out, "both" keeps both as they are;
   * a pair not decided yet stays in, the second one marked to confirm. */
  function settle(items, conflicts, picks = new Map(), reports = []) {
    const out = new Set(); const marks = new Map();
    for (const c of conflicts) {
      const p = picks.get(c.id);
      const a = items.find((x) => x.id === c.a); const b = items.find((x) => x.id === c.b);
      if (!a || !b) continue;
      if (p === 'a') out.add(b.id); else if (p === 'b') out.add(a.id);
      else if (p !== 'both') marks.set(b.id, `[CONFIRM: ${sideOf(b, c.what)} in ${creditText(b, reports)}, ${sideOf(a, c.what)} in ${creditText(a, reports)}]`);
    }
    return items.filter((x) => !out.has(x.id)).map((x) => (marks.has(x.id) ? { ...x, action: `${x.action.replace(/[.!?]?$/, '')} ${marks.get(x.id)}.` } : x));
  }

  /* ---------------- 3. writing ---------------- */
  const LENGTHS = {
    short: { label: 'Short', keep: (a) => MUST.test(`${a.action} ${a.quote}`), ask: 'Be brief: one or two sentences for related actions, with every fact in the list.' },
    standard: { label: 'Standard', keep: (a) => a.kind === 'key', ask: 'Be concise: join related actions in one sentence where it reads well.' },
    detailed: { label: 'Detailed', keep: () => true, ask: 'Give each action its own sentence.' },
  };
  /** What goes in: the chosen length, and what you put in or took out yourself (Map id -> true/false). */
  const chosen = (items, length = 'standard', mine = new Map()) => items.filter((a) => (mine.has(a.id) ? mine.get(a.id) : (LENGTHS[length] || LENGTHS.standard).keep(a)));

  /** How a report is named in the summary: "Report 24-0112", else "Report 2". */
  const creditOf = (r, i) => (r && clean(r.number) ? `Report ${clean(r.number).replace(/^report\s+/i, '')}` : `Report ${i + 1}`);
  const creditText = (a, reports) => a.reports.map((i) => creditOf(reports[i], i)).join('; ');

  /** The sentence of the list for an action, with somebody named. */
  function plainSentence(a, { reports = [], credit = false, date = false } = {}) {
    let s = a.action.trim();
    const known = surname(a.actor);
    if (!known || !inText(known, squash(s))) {
      if (noActor(s).length) s = s.replace(/[.!?]?$/, '') + ` by ${a.actor}.`;
      else if (a.actor === UNKNOWN && !s.includes(UNKNOWN)) s = `${s.replace(/[.!?]?$/, '')} (${UNKNOWN}).`;
      else if (known) s = `According to ${a.actor}, ${/^(?:The|A|An|Officers?|Agents?|Investigators|Surveillance|He|She|They|It)\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s}`;
    }
    const hasT = a.time && timesIn(s).includes(a.time);
    if (new RegExp(DATE_TEXT, 'i').test(s)) { date = false; if (hasT) return credit ? s.replace(/\.?$/, '') + ` (${creditText(a, reports)}).` : s; }
    const at = hasT ? '' : a.time;
    const when = date && a.date ? `On ${fmtDate(a.date)}${at ? `, at approximately ${fmtTime(at)}` : ''}, ` : at ? `At approximately ${fmtTime(at)}, ` : '';
    if (when && /^(?:The|A|An|Officers?|Agents?|Investigators|Surveillance|He|She|They|It)\b/.test(s)) s = s[0].toLowerCase() + s.slice(1);
    s = when + s;
    return credit ? s.replace(/\.?$/, '') + ` (${creditText(a, reports)}).` : s;
  }
  /** The summary straight from the list: what is used when the AI's version doesn't pass. One paragraph for each date. */
  function plainText(list, opts = {}) {
    const out = []; let day = null;
    for (const a of list) {
      const s = plainSentence(a, { ...opts, date: a.date !== day });
      if (a.date !== day || !out.length) out.push(s); else out[out.length - 1] += ` ${s}`;
      day = a.date;
    }
    return out.join('\n\n');
  }
  /** The list in parts for the AI: whole dates where they fit, about this many actions each. */
  function batches(list, max = 10) {
    const days = [];
    for (const a of list) { const d = days[days.length - 1]; if (d && d[0].date === a.date) d.push(a); else days.push([a]); }
    const out = [];
    for (const day of days) {
      for (let i = 0; i < day.length; i += max) {
        const part = day.slice(i, i + max); const last = out[out.length - 1];
        if (last && last.length + part.length <= max && !(i > 0)) last.push(...part); else out.push(part);
      }
    }
    return out;
  }
  function writeMessages(part, { reports = [], credit = false, length = 'standard', style = '', first = true, fix = [], draft = '', sameDay = false } = {}) {
    const system = [
      'You write part of a law-enforcement case summary from a list of ACTIONS that were already checked.',
      '- Write every action in the list, in the order of the list. Add nothing: no fact, name, date, opinion or conclusion that is not in the list.',
      '- Third person, past tense. Never "I", "we", "this officer" or "your affiant".',
      '- Active voice. Every sentence says who or what did the action: "TFO Roe searched the room", never "the room was searched". WHO names them.',
      `- Where WHO is ${UNKNOWN}, write ${UNKNOWN} in its place, exactly so. Never guess.`,
      `- Paragraphs, not a list. A new paragraph for each date, starting with "On" and the date.${sameDay ? ' The first action is on the same date as the paragraph before: do not repeat the date.' : ''}`,
      '- Title and full name the first time, title and last name after that.',
      '- Keep amounts, weights, exhibit numbers, addresses, plates, phone numbers and quoted words exactly.',
      credit ? '- At the end of each sentence put the SOURCE of its actions in parentheses, exactly as given, before the period.' : '- Do not mention the reports or where an action comes from, except where the action itself says so.',
      `- ${(LENGTHS[length] || LENGTHS.standard).ask}`,
      `- Answer with the paragraphs only: no heading, no introduction, no closing sentence.${first ? '' : ' They continue a summary that has begun.'}`,
      style ? `\nWRITE LIKE THIS EXAMPLE (its tone and the way its sentences are built only; it is another case, so never use a name, place, date or fact from it)\n${style}` : '',
    ].filter(Boolean).join('\n');
    const lines = part.map((a, i) => `${i + 1}. DATE: ${a.date ? fmtDate(a.date) : 'not given'}${a.time ? `, ${fmtTime(a.time)}` : ''} | WHO: ${a.actor} | DID: ${a.action}${credit ? ` | SOURCE: ${creditText(a, reports)}` : ''}`).join('\n');
    const msgs = [{ role: 'system', content: system }, { role: 'user', content: `ACTIONS\n${lines}` }];
    if (fix.length) msgs.push({ role: 'assistant', content: draft }, { role: 'user', content: `Write it again, the whole part, and correct this:\n${fix.map((f) => `- ${f}`).join('\n')}\nAnswer with the paragraphs only.` });
    return msgs;
  }

  // "was recovered", "were conducted" with no "by": nobody is named as doing it.
  const STATIVE = /^(?:located|registered|named|called|known|born|dressed|parked|involved|related|based|used to|married|employed|armed|alone|present|aware|unable|able|visible|intoxicated|closed|locked|unlocked|occupied|unoccupied|red|excited|tired|injured|deceased|dated|titled|entitled|assigned|supposed|scheduled|convicted|connected|concerned)$/i;
  const IRREGULAR = 'made|found|taken|seen|given|sent|done|held|kept|brought|bought|sold|told|shown|driven|written|read|met|put|paid|heard|left|stolen|shot|hidden|thrown|known|begun|drawn|set';
  /** The sentences that say something was done and not by whom. */
  function noActor(text) {
    const re = new RegExp(`\\b(?:was|were|been|being)\\s+(?:(?:also|then|later|subsequently|again|\\w+ly)\\s+)*(\\w+ed|${IRREGULAR})\\b`, 'gi');
    return sentences(text).filter((s) => {
      const t = s.replace(/"[^"]*"|“[^”]*”/g, '""');
      for (const m of t.matchAll(re)) {
        if (STATIVE.test(m[1])) continue;
        const rest = t.slice(m.index + m[0].length).split(/[;.]|,\s*(?:and|but|then)\s/)[0];
        if (!/\bby\s+(?!(?:using|means|way|phone|telephone|mail|email|text|vehicle|car|foot|the (?:time|end|side)|(?:approximately )?\d|\w+ing\b))/i.test(rest)) return true;
      }
      return false;
    });
  }
  /** "I", "we", "my"… outside quoted words. */
  const selfIn = (text) => sentences(text).filter((s) => /\b(?:I|we|my|our|us|me|this officer|your affiant)\b(?!\.)/.test(s.replace(/"[^"]*"|“[^”]*”/g, '').replace(/\b(?:Phase|Type|Class|Title|Schedule|Section|Level|Part) I\b/g, '')));

  /** An action is in the text: its measured facts, times and most of its words. */
  function isIn(a, text) {
    const t = squash(text); const have = content(text);
    const want = [...content(a.action)];
    const share = want.length ? want.filter((w) => have.has(w)).length / want.length : 1;
    const times = timesIn(text);
    return share >= 0.6 && numbersIn(a.action).every((n) => numbersIn(text).includes(n)) && (!a.time || times.includes(a.time))
      && (a.actor === UNKNOWN ? text.includes(UNKNOWN) : !surname(a.actor) || inText(surname(a.actor), t));
  }
  /** What is wrong with the AI's paragraphs for these actions: [] when they can be used. */
  function problems(text, part, { reports = [], credit = false } = {}) {
    const out = [];
    const t = clean(text);
    if (!t) return ['Nothing was written.'];
    for (const a of part) if (!isIn(a, text)) out.push(`Left out or changed: ${a.actor}: ${a.action}${a.time ? ` (${fmtTime(a.time)})` : ''}`);
    const list = part.map((a) => `${fmtDate(a.date)} ${fmtTime(a.time)} ${a.actor} ${a.action} ${creditText(a, reports)}`).join('\n');
    const nums = numbersIn(list);
    const added = [...C.newFacts(text, list), ...numbersIn(text).filter((n) => !nums.includes(n))];
    if (added.length) out.push(`Not in the list, take it out: ${[...new Set(added)].join(', ')}`);
    for (const s of noActor(text)) out.push(`Say who did it: "${s}"`);
    for (const s of selfIn(text)) out.push(`Write it in the third person: "${s}"`);
    if (/\[[A-Z]+_\d+\]/.test(text)) out.push('Take out the placeholders of the example.');
    if (credit) for (const a of part) for (const i of a.reports) if (!text.includes(creditOf(reports[i], i))) { out.push(`Give the source: ${creditOf(reports[i], i)}`); break; }
    return [...new Set(out)];
  }

  /** The most useful paragraphs of an example, for its style: the ones that tell what happened. */
  function styleSample(text, max = 2200) {
    const paras = String(text || '').split(/\n\s*\n/).map(clean).filter((p) => C.wordCount(p) >= 18);
    const score = (p) => (p.match(/\b(?:observed|stated|said|told|located|recovered|conducted|obtained|received|identified|reviewed|learned|met|purchased|arrested|searched|posted|sent|messaged)\b/gi) || []).length / Math.sqrt(C.wordCount(p)) - (/\b(?:hereby|pursuant|whereas|shall|commanded|training and experience|affiant (?:is|has been)|the following (?:records|information|items))\b/i.test(p) ? 1 : 0);
    const best = paras.map((p, i) => ({ p, i, s: score(p) })).sort((a, b) => b.s - a.s);
    const out = []; let n = 0;
    for (const x of best) { if (n + x.p.length > max && n) continue; out.push({ ...x, p: x.p.slice(0, max) }); n += x.p.length; if (n >= max) break; }
    return out.sort((a, b) => a.i - b.i).map((x) => x.p).join('\n\n');
  }

  /** A sentence put into the summary at its date: after that date's paragraph, or as a new one in order. */
  function putIn(text, sentence, date) {
    const paras = String(text || '').split(/\n\s*\n/).filter((p) => p.trim());
    if (!paras.length) return sentence;
    let day = ''; let at = -1; let before = paras.length;
    paras.forEach((p, i) => {
      const m = new RegExp(DATE_TEXT, 'i').exec(p);
      const d = m ? isoDate(m[0]) : '';
      if (d) day = d;
      if (date && day === date) at = i;
      if (date && d && d > date && before === paras.length) before = i;
    });
    if (at >= 0) paras[at] = `${paras[at].trimEnd()} ${sentence}`;
    else paras.splice(date ? before : paras.length, 0, sentence);
    return paras.join('\n\n');
  }

  /* ---------------- the whole run (ask: the AI calls, so the tests can stand in for it) ---------------- */
  /** Read the reports. ask.json(messages, schema) -> object. -> { perReport, missed, dropped } */
  async function readReports(reports, ask, onStep = () => {}) {
    const parts = reports.map((r) => chunkSentences(r.text));
    const total = parts.reduce((n, p) => n + p.length, 0);
    const perReport = []; const missed = []; let dropped = 0; let done = 0;
    for (let r = 0; r < reports.length; r++) {
      const { author = '' } = reports[r];
      const sents = parts[r].flat();
      const state = { date: '' };
      const actions = [];
      let from = 0;
      for (const mineS of parts[r]) {
        const part = mineS.join('\n\n');
        onStep({ step: 'read', report: r, done: ++done, total });
        const start = from; from += mineS.length;
        const before = state.date;
        const take = (raw) => { const got = parseActions(raw, { source: part, sents: mineS, report: r, author, state }); dropped += got.dropped; return got.actions; };
        let list = take(await ask.json(readMessages(part, { author, date: before }), ACTIONS_SCHEMA));
        // What it passed over and has facts in it: asked for once more.
        const again = uncovered(mineS, list).filter((s) => s.facts).map((s) => s.text);
        if (again.length) {
          state.date = before;
          list = [...list, ...take(await ask.json(readMessages(part, { author, date: before, missed: again }), ACTIONS_SCHEMA))];
        }
        // In the report's order. One asked for again has the date of the action before it, not of the last one.
        list.sort((a, b) => a.at[0] - b.at[0]);
        const own = (a) => new RegExp(DATE_TEXT, 'i').test(a.at.map((i) => mineS[i]).join(' '));
        let day = before;
        for (const a of list) { if (own(a) && a.date) day = a.date; else if (again.length && day) a.date = day; }
        state.date = day || state.date;
        const seen = new Set();
        for (const a of list) {
          const k = `${a.at.join()}|${squash(a.action)}`;
          if (seen.has(k)) continue;
          seen.add(k); actions.push({ ...a, at: a.at.map((i) => i + start) });
        }
      }
      perReport.push(actions);
      missed.push(...uncovered(sents, actions).map((s) => ({ ...s, report: r })));
    }
    return { perReport, missed, dropped };
  }
  /** Write the summary from the chosen actions. ask.text(messages) -> string. -> { text, plain: how many parts came from the list as it is } */
  async function writeSummary(list, opts, ask, onStep = () => {}, onText = () => {}) {
    const parts = batches(list);
    const out = []; let plain = 0;
    for (let i = 0; i < parts.length; i++) {
      onStep({ step: 'write', done: i + 1, total: parts.length });
      const sameDay = i > 0 && parts[i - 1][parts[i - 1].length - 1].date === parts[i][0].date;
      const o = { ...opts, first: i === 0, sameDay };
      let text = C.cleanEdit(await ask.text(writeMessages(parts[i], o)));
      let bad = problems(text, parts[i], o);
      if (bad.length) {
        const second = C.cleanEdit(await ask.text(writeMessages(parts[i], { ...o, fix: bad.slice(0, 12), draft: text })));
        const still = problems(second, parts[i], o);
        if (still.length) { text = plainText(parts[i], o); plain++; } else text = second;
        bad = still;
      }
      out.push(text);
      onText(out.join('\n\n'));
    }
    return { text: out.join('\n\n'), plain };
  }

  const api = { UNKNOWN, isoDate, hasDate, timesIn, fmtDate, fmtTime, reportHeader, firstPerson, sentences, chunks, ACTIONS_SCHEMA, readMessages, parseActions, thirdPerson, uncovered, alike, merge, settle, sideOf, inOrder, LENGTHS, chosen, creditOf, creditText, plainSentence, plainText, batches, writeMessages, noActor, selfIn, problems, styleSample, putIn, readReports, writeSummary };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CVReportSummary = api;
})(this);
