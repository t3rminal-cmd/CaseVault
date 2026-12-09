/* CaseVault drafts — the local AI calls: inline suggestions and "Draft with AI".
 *
 * Everything goes to the Ollama engine on this computer (127.0.0.1:11434) found by the checker's
 * engine detection (js/checker/ai.js). The page's Content-Security-Policy blocks every other
 * address, so nothing typed in a draft can leave the machine.
 */
'use strict';

(function (root) {
  const T = typeof module !== 'undefined' && module.exports ? require('../checker/nlp.js') : root.CVText;
  const AI = typeof module !== 'undefined' && module.exports ? require('../checker/ai.js') : root.CVAI;
  const D = typeof module !== 'undefined' && module.exports ? require('./draft-core.js') : root.CVDraft;
  // v1.165: the time chosen on this PC (js/checker/ai.js keepAlive), read at each request.
  const keepAlive = () => (AI.keepAlive ? AI.keepAlive() : AI.KEEP_ALIVE);

  /** Smallest installed chat model (fast enough for suggestions while typing). */
  function fastModel(detected) {
    if (!detected || detected.status !== 'connected') return null;
    if (detected.profiles && detected.profiles.light) return detected.profiles.light;
    const sized = detected.chat.filter((m) => m.size != null && m.size >= 0.5).sort((a, b) => a.size - b.size);
    return (sized[0] || detected.chat[0] || {}).name || null;
  }

  /**
   * Context size for a model: that of the profile it belongs to. Every request to one model uses
   * the same num_ctx, because Ollama reloads the model whenever it changes.
   */
  function numCtxForModel(detected, model) {
    const profiles = (detected && detected.profiles) || {};
    const key = Object.keys(profiles).find((k) => profiles[k] === model);
    return AI.numCtxFor(key);
  }

  /** "Small" models (under 5B parameters) are fine for suggestions but weak for whole drafts. */
  function isSmallModel(detected, model) {
    const m = ((detected && detected.chat) || []).find((x) => x.name === model);
    return !!(m && m.size != null && m.size < 5);
  }

  /* ---------------- inline suggestions ---------------- */

  const SUGGEST_SYSTEM = [
    'You are the autocomplete in a text editor for case documents.',
    'Continue the user\'s text with the next few words, at most ONE sentence.',
    'Only use facts that appear in the case context or the text. If a fact is unknown, stop before it.',
    'Output only the continuation text: no quotes, no explanations, no repetition of the text.',
  ].join(' ');

  function suggestPrompt(before, caseInfo) {
    const ctx = caseInfo ? [caseInfo.title && `Case: ${caseInfo.title}`, caseInfo.number && `Number: ${caseInfo.number}`, caseInfo.client && `Client: ${caseInfo.client}`].filter(Boolean).join('\n') : '';
    return `${ctx ? `CASE CONTEXT\n${ctx}\n\n` : ''}TEXT SO FAR (continue it)\n${String(before).slice(-1500)}`;
  }

  async function suggest({ base, model, before, caseInfo, signal, fetchImpl, numCtx = AI.DEFAULT_CTX }) {
    fetchImpl = fetchImpl || ((...a) => globalThis.fetch(...a));
    const res = await fetchImpl(`${base}/api/generate`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        system: SUGGEST_SYSTEM,
        prompt: suggestPrompt(before, caseInfo),
        stream: false,
        keep_alive: keepAlive(),
        options: { num_predict: 40, temperature: 0.2, top_p: 0.9, stop: ['\n\n'], num_ctx: numCtx },
      }),
    });
    if (!res.ok) throw new Error(`AI engine: ${res.status}`);
    return (await res.json()).response || '';
  }

  /* ---------------- Draft with AI ---------------- */

  const DRAFT_RULES = [
    'You write draft documents for a case file.',
    'Use ONLY facts that appear in the CASE MATERIAL below. Never invent names, dates, times, places, numbers, badge numbers, courts, charges or quotes.',
    'Wherever a needed fact is missing or uncertain, write a placeholder in exactly this form: [CONFIRM: what is needed]. For example [CONFIRM: affiant badge number] or [CONFIRM: court name].',
    'When you state a fact from a report, keep its wording and numbers exactly as in the material.',
    'Reference material (the street value chart, code lists) is only for wording, street values and codes: never treat it as facts about this case.',
    'Writing examples only show HOW to write (structure, headings, tone, phrasing). Their names, dates, places, numbers and events belong to other cases and must never appear in this draft.',
    'Directives are rules to follow. Where the draft relies on one, you may cite it by its title.',
    'Write in Markdown: # headings, short paragraphs, numbered paragraphs where the document type expects them.',
    'Output only the document itself, with no introduction or closing remarks.',
  ].join('\n');

  function clip(s, n) {
    s = String(s || '').trim();
    return s.length > n ? `${s.slice(0, n)} …[shortened]` : s;
  }

  const notesChars = (numCtx) => (numCtx >= 8192 ? 4000 : 2000);

  /**
   * Build the chat messages for a first draft. All inputs are plain data (easy to test):
   * { type, template, instructions, caseObj, timeline, notes, passages: [{ docName, page, sheet, row, text }],
   *   references: [{ title, text }], examples: [{ title, text }], directives: [{ title, text }], behavior }
   *   references are lists to follow (the value chart, code lists); examples are Library samples to
   *   write like (never their facts); directives are Library rules; behavior is the writing
   *   instruction prompt (DEA-6 style by default, js/library.js).
   */
  // header: true starts the draft with a header block (officer, ASA/AUSA, numbers); false (the
  // default) starts straight with the summary. fields: the case's Report Fields as text.
  function draftMessages({ type = 'other', template = '', instructions = '', caseObj = {}, timeline = { events: [] }, notes = '', passages = [], references = [], examples = [], directives = [], behavior = '', numCtx = 8192, header = false, fields = '', part = null, glossary = '', bank = '', elements = [] }) {
    const t = D.DOC_TYPES[type] || D.DOC_TYPES.other;
    const c = caseObj || {};
    const d = c.dates || {};
    const facts = [
      `Title: ${c.title || '(none)'}`, `File number: ${c.fileNumber || '(none)'}`, `Case number: ${c.number || '(none)'}`, `Client: ${c.client || '(none)'}`,
      `Status: ${c.status || '(none)'}`, `Opened: ${d.opened || '(none)'}`, c.tags && c.tags.length ? `Tags: ${c.tags.join(', ')}` : null,
      c.agencyNumber ? `Agency case number: ${c.agencyNumber}` : null,
      Array.isArray(c.partners) && c.partners.length && root.CVDraft ? `LEO partners: ${root.CVDraft.partnersText(c.partners)}` : null,
      ...(Array.isArray(c.suspects) ? c.suspects : []).filter((x) => x && x.name).map((x) => `Suspect (${!x.role || x.role === 'Main' ? 'Primary' : x.role}): ${[x.name, x.dob ? `DOB ${x.dob}` : '', x.residence].filter(Boolean).join(', ')}`),
      ...contactLines(c.contacts),
    ].filter(Boolean).join('\n');
    const events = (timeline.events || []).map((e) => `- ${e.date}${e.time ? ` ${e.time}` : ''} [${e.kind === 'deadline' ? 'deadline' : 'event'}${e.done ? ', done' : ''}] ${e.title}${e.note ? ` (${e.note.replace(/\s+/g, ' ')})` : ''}`).join('\n');
    // Room for the case material: the context window, less the answer (~1/3 of it), the rules,
    // the template and the other material. Passages (best first) are dropped when they don't fit.
    const reserve = Math.round(numCtx / 3);
    // Library and reference material share at most a third of the window: directives first, then
    // examples (each shortened to fit), then the reference lists.
    let refBudget = Math.floor((numCtx / 3) * 3.5);
    const take = (list) => {
      const out = [];
      const items = (list || []).filter((r) => String(r.text || '').trim());
      items.forEach((r, i) => {
        if (refBudget < 200) return;
        const text = String(r.text).trim();
        const share = Math.floor(refBudget / (items.length - i));
        const block = `### ${r.title}\n${text.length > share ? `${text.slice(0, Math.max(0, share - 40))} …[shortened]` : text}`;
        refBudget -= block.length;
        out.push(block);
      });
      return out.join('\n\n');
    };
    const dirText = take(directives);
    const exText = take(examples);
    const refText = take(references);
    const fixed = AI.tokensOf(dirText) + AI.tokensOf(exText) + AI.tokensOf(refText) + AI.tokensOf(behavior) + AI.tokensOf(DRAFT_RULES) + AI.tokensOf(template) + AI.tokensOf(instructions) + AI.tokensOf(facts) + AI.tokensOf(events)
      + AI.tokensOf(clip(notes, notesChars(numCtx))) + 200;
    let budget = Math.max(1200, Math.floor((numCtx - reserve - fixed) * 3.5));
    const docs = [];
    for (const p of passages) {
      const where = p.sheet != null ? `${p.sheet} row ${p.row}` : p.page ? `page ${p.page}` : '';
      const block = `[${p.docName}${where ? `, ${where}` : ''}]\n${p.text}`;
      if (block.length > budget) break;
      budget -= block.length;
      docs.push(block);
    }
    const material = [
      `## Case details\n${facts}`,
      `## Timeline\n${events || '(no timeline entries)'}`,
      fields ? `## Report fields (entered by the investigator)\n${fields}` : null,
      `## Notes\n${clip(notes, notesChars(numCtx)) || '(no notes)'}`,
      glossary || null, // v1.183: the terms the material uses, from Terminology
      `## Passages from attached documents\n${docs.join('\n\n') || '(no documents)'}`,
      dirText ? `## Directives to follow (rules; cite them where relevant)\n${dirText}` : null,
      exText ? `## Writing examples (copy their structure, headings, tone and phrasing; NEVER their facts, names, dates or numbers)\n${exText}` : null,
      refText ? `## Reference material (lists to follow for wording, values and codes; NOT facts of this case)\n${refText}` : null,
      bank ? `## Approved language (use it word for word where it fits; NOT facts of this case)\n${bank}` : null, // v1.183: the Language Bank
    ].filter(Boolean).join('\n\n');
    // v1.182: one part at a time (small models do better with a short, focused request).
    const partLine = part ? `Write ONLY ${part.name} now (part ${part.index + 1} of ${part.total}). Do not write any other part, and no heading for a part you were not asked for.${String(part.written || '').trim() ? `\n\nALREADY WRITTEN (do not repeat it; continue after it):\n${String(part.written).trim().length > 3000 ? `…${String(part.written).trim().slice(-3000)}` : String(part.written).trim()}` : ''}` : '';
    const task = [
      part ? `Write one part of: ${t.label}.` : `Write a first draft of: ${t.label}.`,
      t.guide,
      template ? `Follow this template's structure and wording. Replace every [CONFIRM: ...] you can fill from the material with the fact; leave the rest as [CONFIRM: ...]:\n\n${template}` : '',
      part && part.index > 0 ? '' : header
        ? 'Start with a header block that lists the case officer, the prosecutor (ASA or AUSA), the file number, case number and federal jacket number, and the date, taken from the case details (write [CONFIRM: ...] for any that are missing).'
        : 'Do not write a header block of names, officers or numbers. Begin directly with the summary (SYNOPSIS) of the report.',
      instructions ? `Extra instructions from the user: ${instructions}` : '',
      (elements || []).length ? `Make sure the draft covers each of these, from the case material (write [CONFIRM: …] where it doesn't say):\n${elements.map((x) => `- ${x}`).join('\n')}` : '',
      partLine,
    ].filter(Boolean).join('\n\n');
    return [
      { role: 'system', content: behavior ? `${DRAFT_RULES}\n\nHOW TO WRITE\n${behavior}` : DRAFT_RULES },
      { role: 'user', content: `CASE MATERIAL\n\n${material}\n\n---\n\nTASK\n\n${task}` },
    ];
  }

  // "Case officer: Name, email, phone" lines from the Details tab's contacts.
  function contactLines(k) {
    if (!k) return [];
    const line = (role, p) => { const bits = p ? [p.name, p.email, p.phone].map((x) => String(x || '').trim()).filter(Boolean) : []; return bits.length ? `${role}: ${bits.join(', ')}` : null; };
    return [line('Case officer', k.officer), line((k.prosecutor && k.prosecutor.title) || 'Prosecutor', k.prosecutor),
      ...(Array.isArray(k.others) ? k.others : []).map((o) => line(String(o.role || '').trim() || 'Contact', o))].filter(Boolean);
  }

  /** Re-phrase a passage the way DEA reports are written (Reports → Re-phrase). */
  const DEA_STANDARD = [
    'Rewrite the text the way a DEA Report of Investigation (DEA-6) is written:',
    '- past tense, third person ("SA Doe observed…"); no "I" unless the text is an affidavit;',
    '- short, factual sentences; one fact per sentence; no opinions, adjectives or speculation;',
    '- exact dates (month day, year), 24-hour times, full names on first use and surnames after;',
    '- agents and officers by title (SA, TFO, Det.); defendants and subjects in capitals as SURNAME, First where the original does;',
    '- amounts written exactly as in the original (never change a number, weight, date or name).',
    'Keep every fact, number, name and [CONFIRM: ...] marker exactly. Do not add facts. Output only the rewritten text.',
  ].join('\n');
  function rephraseMessages(text, behavior = '') {
    return [
      { role: 'system', content: behavior ? `${DEA_STANDARD}\n\nHOUSE STYLE\n${behavior}` : DEA_STANDARD },
      { role: 'user', content: text },
    ];
  }

  /* v1.181: Ask AI to Edit: a selection (or the whole narrative) changed the way the investigator
   * asks, with the case's facts at hand. */
  const EDIT_PROMPTS = [
    { id: 'tighten', label: 'Tighten', prompt: 'Make it more concise without losing any fact.' },
    { id: 'tense', label: 'Third Person, Past Tense', prompt: 'Write it in the third person and the past tense.' },
    { id: 'times', label: 'Add Times and Places', prompt: 'Add the date, time and place of each event, from the case material.' },
    { id: 'order', label: 'Time Order', prompt: 'Put the events in time order.' },
    { id: 'grammar', label: 'Grammar Only', prompt: 'Fix spelling, grammar and punctuation only. Do not change the wording otherwise.' },
  ];
  /* v1.193: the Narrative Helper: text pasted on the left (one or several pieces) polished on the
   * right, as the prompt at the top asks. The modes are quick prompts; Affidavit cuts what doesn't
   * bear on probable cause and keeps every fact that does. */
  /* v1.194: keep: the least share of the words on the left the result keeps (Polish keeps about the
   * same length; notes are written out longer); 0 = no floor (Tighten). */
  const POLISH_MODES = [
    { id: 'polish', label: 'Polish', keep: 0.85, prompt: 'Polish it into a readable narrative in paragraph form, in chronological order: first person, past tense, every fact stated plainly. Do not summarize or shorten it.' },
    { id: 'combine', label: 'Combine Into One', keep: 0.7, prompt: 'Combine the pieces into one readable narrative in paragraph form, in chronological order. Where pieces repeat the same event, write it once with every detail from each. Keep every fact.' },
    { id: 'affidavit', label: 'Affidavit: Cut the Fat, Keep the PC', keep: 0.5, affidavit: true, prompt: 'Rewrite it as the probable cause section of an affidavit: cut the fat, keep every fact that establishes probable cause, stated in full.' },
    { id: 'notes', label: 'Write From Notes', keep: 1, prompt: 'Write the narrative from these notes in readable paragraphs, in chronological order: first person, past tense, with the date, time and place of each event. Every note becomes at least one full sentence. Use only the facts given.' },
    { id: 'tighten', label: 'Tighten', keep: 0, prompt: 'Make it more concise without losing any fact.' },
    { id: 'grammar', label: 'Grammar Only', keep: 0.95, prompt: 'Fix spelling, grammar and punctuation only. Do not change the wording otherwise.' },
  ];
  const wordCount = (t) => (String(t || '').match(/\S+/g) || []).length;
  /** v1.194: how long the result should be: { words, min, about } (min 0: no floor). An instruction
   * typed in the box asks for the Polish length unless it asks to shorten. */
  function polishLength(text, modeId, instruction = '') {
    const words = wordCount(text);
    const mode = POLISH_MODES.find((m) => m.id === modeId);
    let keep = mode ? mode.keep : (/\b(shorten|shorter|concise|cut|trim|tighten|summar|brief|condense)/i.test(instruction) ? 0 : POLISH_MODES[0].keep);
    if (words < 40) keep = 0; // a line or two: no floor
    const min = Math.round(words * keep);
    const about = Math.round(words * (mode && mode.id === 'notes' ? 1.4 : keep >= 0.85 ? 1 : keep >= 0.7 ? 0.85 : 0.65));
    return { words, min, about: keep ? about : 0 };
  }
  /** v1.194: the context window a polish needs (the prompt, plus the answer at the same length and more),
   * never less than the profile's and at most 16K. */
  function polishCtx(messages, srcWords, base = AI.DEFAULT_CTX) {
    const prompt = messages.reduce((n, m) => n + AI.tokensOf(m.content), 0);
    const answer = Math.ceil(srcWords * 1.4 * 1.4) + 300;
    const need = prompt + answer + 200;
    return Math.min(16384, Math.max(base, Math.ceil(need / 2048) * 2048));
  }
  /** v1.194: the case material cut to what fits next to the text and its answer (the text comes first). */
  function fitMaterial(material, text, max = 16384) {
    const m = String(material || '');
    const budget = max - AI.tokensOf(text) * 3 - 1500;
    if (budget <= 200) return '';
    const chars = Math.floor(budget * 3.5);
    return m.length <= chars ? m : `${m.slice(0, chars)}\n…`;
  }
  /** v1.194: when the answer came back too short, ask once more for all of it. */
  function fullerMessages(messages, draft, { words, min, about }) {
    return [...messages, { role: 'assistant', content: draft }, { role: 'user', content: `That is too short: ${wordCount(draft)} words, and TEXT is ${words}. Facts were left out or summarized. Write it again in full: about ${about || min} words and no fewer than ${min}, readable paragraphs in chronological order, every fact from TEXT stated plainly (who, what, when, where, how). Answer with the text only.` }];
  }
  /** The pieces of the text on the left: separated by a line of --- (or ***, ===), else one piece. */
  function polishPieces(text) {
    const parts = String(text || '').split(/^\s*(?:-{3,}|\*{3,}|={3,})\s*$/m).map((x) => x.trim()).filter(Boolean);
    return parts.length ? parts : [];
  }
  /** What probable cause needs in an affidavit, and what to cut (the Affidavit mode, and any affidavit kind). */
  const PC_RULES = [
    'AFFIDAVIT: write it as the probable cause section of an affidavit, first person ("your affiant" or "I"), past tense, numbered paragraphs in time order.',
    'KEEP every fact that supports probable cause: who did what; when (date and time); where (addresses, apartment or unit, vehicle make, model, color and plate); how the affiant knows it (personal observation, surveillance, a controlled buy and how it was controlled: the buyer searched before and after, recorded funds, kept in sight, the drugs field-tested or sent to the lab); a source\'s reliability and how the information was corroborated; the link (nexus) between the crime, the evidence and the place, vehicle, person or device to be searched; and how recent it is.',
    'CUT: repetition, filler words, opinions and conclusions without the facts behind them, and routine steps that do not bear on probable cause (radio traffic, who drove which car, meeting times of the team, administrative steps), and boilerplate.',
    'NEVER drop a name, date, time, address, amount, weight, exhibit or inventory number, or a quote. When in doubt whether a fact bears on probable cause, keep it.',
  ];
  function polishMessages({ text = '', instruction = '', affidavit = false, material = '', behavior = '', kind = '', length = null } = {}) {
    const pieces = polishPieces(text);
    const grammarOnly = /spelling, grammar and punctuation only/i.test(instruction);
    const system = [
      'You are an editor for law-enforcement reports and affidavits. The investigator pasted TEXT on the left of the screen; you write the polished version for the right, as the INSTRUCTION asks.',
      '- Take facts only from TEXT and CASE MATERIAL. Never invent a fact. When a fact the instruction needs is not there, write [CONFIRM: what is needed].',
      '- Keep every name, date, time, address, amount, weight, exhibit and inventory number and quote from TEXT unless the INSTRUCTION says to leave something out.',
      pieces.length > 1 ? `- TEXT has ${pieces.length} pieces (PIECE 1, PIECE 2…), which may overlap. Make them one narrative in time order: an event told in more than one piece is written once, with every detail from each.` : '',
      ...(affidavit ? PC_RULES.map((r) => `- ${r}`) : []),
      !affidavit && !grammarOnly ? '- Write readable paragraphs of full sentences (not a list or bullet points), one paragraph for each event or time, in chronological order. State each fact plainly: who, what, when, where and how.' : '',
      length && length.min ? `- LENGTH: TEXT is ${length.words} words. Write about ${length.about} words and never fewer than ${length.min}. Do not summarize or merge facts away: every fact in TEXT gets its own clause or sentence.` : '',
      kind ? `- It is for: ${kind}.` : '',
      '- Answer with the polished text only: no introduction, no explanation, no notes, no quotation marks or code fences around it.',
      behavior ? `\nHOUSE STYLE\n${behavior}` : '',
    ].filter(Boolean).join('\n');
    const body = pieces.length > 1 ? pieces.map((p, i) => `PIECE ${i + 1}\n${p}`).join('\n\n') : String(text).trim();
    const user = `${material ? `CASE MATERIAL (facts you may use)\n${material}\n\n` : ''}INSTRUCTION\n${String(instruction).trim() || POLISH_MODES[0].prompt}\n\nTEXT\n${body}`;
    return [{ role: 'system', content: system }, { role: 'user', content: user }];
  }
  /** v1.193: the key facts of the text on the left (names, dates, times, amounts, weights) the polished version left out. */
  const droppedFacts = (source, polished) => newFacts(source, polished);

  /** The messages for an edit. text: the selection, or the whole narrative (whole: true); material: the case's facts as text. */
  function editMessages({ text = '', instruction = '', whole = false, material = '', behavior = '' } = {}) {
    const system = [
      'You edit part of a law-enforcement report exactly as the investigator asks.',
      '- Do what is asked and nothing more. Keep every fact, name, date, time, amount, weight and exhibit number that you are not asked to change.',
      '- Take any new fact only from CASE MATERIAL. When a fact you need is not there, write [CONFIRM: what is needed] instead. Never invent facts.',
      '- Answer with the edited text only: no introduction, no explanation, no quotation marks or code fences around it.',
      whole ? '- TEXT is the whole narrative: return the whole narrative, edited.' : '- TEXT is a part of the narrative: return only what replaces it (or, when asked to write something new, only the new text).',
      behavior ? `\nHOUSE STYLE\n${behavior}` : '',
    ].filter(Boolean).join('\n');
    const user = `${material ? `CASE MATERIAL (facts you may use)\n${material}\n\n` : ''}INSTRUCTION\n${String(instruction).trim()}\n\nTEXT\n${String(text).trim() || '(empty: write new text)'}`;
    return [{ role: 'system', content: system }, { role: 'user', content: user }];
  }
  /** The AI's answer without a "Here is the edited text:" line or code fences around it. */
  function cleanEdit(out) {
    let t = String(out || '').replace(/\r\n?/g, '\n').trim();
    t = t.replace(/^```[a-z]*\n([\s\S]*?)\n```$/i, '$1').trim();
    t = t.replace(/^(?:here(?:'s| is)|sure[,!]?|below is|the (?:edited|revised|rewritten) (?:text|version|narrative))[^\n]{0,80}:\s*\n+/i, '').trim();
    if (/^"[\s\S]*"$/.test(t) && !/"/.test(t.slice(1, -1))) t = t.slice(1, -1).trim();
    return t;
  }
  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  /** The dates in a text, as YYYY-MM-DD (March 14, 2026 · 3/14/2026 · 2026-03-14). */
  function datesIn(text) {
    const out = new Set(); const t = String(text || '');
    const pad = (n) => String(n).padStart(2, '0');
    for (const m of t.matchAll(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g)) out.add(`${m[1]}-${pad(m[2])}-${pad(m[3])}`);
    for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) out.add(`${m[3]}-${pad(m[1])}-${pad(m[2])}`);
    for (const m of t.matchAll(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2}),?\s+(\d{4})\b/gi)) out.add(`${m[3]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}-${pad(m[2])}`);
    return out;
  }
  /* v1.194: notes say Apt, St, Ave; the polished text says Apartment, Street, Avenue (and back). */
  const ABBR = {};
  [['apt', 'apartment'], ['st', 'street'], ['ave', 'avenue'], ['rd', 'road'], ['blvd', 'boulevard'], ['dr', 'drive'], ['ln', 'lane'], ['ct', 'court'], ['hwy', 'highway'], ['pkwy', 'parkway'], ['pl', 'place'], ['ste', 'suite'], ['bldg', 'building'], ['cir', 'circle'], ['ter', 'terrace'], ['mt', 'mount'], ['ft', 'fort']]
    .forEach(([a, b]) => { (ABBR[a] = ABBR[a] || []).push(b); (ABBR[b] = ABBR[b] || []).push(a); });
  /**
   * What the AI's text says that neither the text it was given nor the case material does: dates,
   * times, dollar amounts, weights and capitalised names. -> [strings], to check before using it.
   */
  function newFacts(out, ...sources) {
    const src = sources.map((x) => String(x || '')).join('\n');
    const low = src.toLowerCase().replace(/\s+/g, ' ');
    const has = (x) => low.includes(String(x).toLowerCase().replace(/\s+/g, ' '));
    const found = [];
    const add = (x) => { if (!found.includes(x)) found.push(x); };
    const srcDates = datesIn(src);
    const o = String(out || '');
    for (const m of o.matchAll(/\b(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4}|(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})\b/gi)) {
      const [iso] = [...datesIn(m[0])];
      if (iso && !srcDates.has(iso)) add(m[0]);
    }
    const digits = (x) => String(x).replace(/[^\d.]/g, '');
    // Times as 24-hour H:MM, so 2:30 p.m., 14:30 and 1430 hours are the same time.
    const TIME = /\b(\d{1,2}):(\d{2})\s*([ap])?\.?\s?m?\.?(?![\w])|\b(\d{2})(\d{2})\s*(?:hours|hrs)\b/gi;
    const timeKey = (m) => {
      if (m[4]) return `${Number(m[4])}:${m[5]}`;
      let hh = Number(m[1]);
      const ap = (m[3] || '').toLowerCase();
      if (ap === 'p' && hh < 12) hh += 12;
      if (ap === 'a' && hh === 12) hh = 0;
      return `${hh}:${m[2]}`;
    };
    const srcTimes = new Set([...src.matchAll(TIME)].map(timeKey));
    for (const m of o.matchAll(TIME)) if (!srcTimes.has(timeKey(m))) add(m[3] ? m[0].trim() : m[0].trim().replace(/\.+$/, ''));
    const srcNums = new Set([...src.matchAll(/\d[\d,]*(?:\.\d+)?/g)].map((m) => Number(digits(m[0]))));
    for (const m of o.matchAll(/\$\s?\d[\d,]*(?:\.\d{2})?|\b\d+(?:\.\d+)?\s?(?:grams?|g|kilograms?|kg|ounces?|oz|pounds?|lbs?)\b/gi)) {
      if (!srcNums.has(Number(digits(m[0])))) add(m[0].trim());
    }
    const skip = new Set(['The', 'On', 'At', 'In', 'During', 'After', 'Before', 'Then', 'SA', 'TFO', 'GS', 'Exhibit', 'CONFIRM', 'DETAILS', 'SYNOPSIS', 'INDEXING', 'Det', 'Officer', 'Agent', 'Special', 'Task', 'Force']);
    for (const m of o.matchAll(/\b([A-Z][a-z]+|[A-Z]{2,})(?:\s+(?:[A-Z]\.\s+)?([A-Z][a-z]+|[A-Z]{2,}))+\b/g)) {
      const words = m[0].split(/\s+/).filter((w) => !skip.has(w.replace(/\.$/, '')));
      if (words.length < 2) continue;
      if (MONTHS.includes(words[0].toLowerCase())) continue;
      if (!words.every((w) => { const x = w.replace(/\.$/, ''); return has(x) || (ABBR[x.toLowerCase()] || []).some(has); })) add(words.join(' '));
    }
    return found;
  }

  /* v1.182: drafting one part at a time, for the document types with known parts. */
  const SECTION_PLANS = {
    dea6: ['the SYNOPSIS (two or three sentences)', 'the DETAILS (numbered paragraphs in time order)', 'the INDEXING (each person, business, vehicle and telephone number, one per line)'],
    affidavit: ['the affiant\'s introduction, training and experience', 'the facts that establish probable cause, in numbered paragraphs in time order', 'the conclusion and what is asked of the court'],
    summary: ['the overview paragraph and the parties involved', 'the dated chronology of key events', 'the evidence and documents, and the open questions'],
    supplemental: ['the narrative of what happened, in time order', 'the evidence and property, and what is still to be done'],
  };
  const sectionPlan = (type) => SECTION_PLANS[type] || null;

  /** v1.182: the case's facts in a request, without the Library's examples, the directives and the reference lists (which are not this case's facts). */
  function factsOnly(messages) {
    const text = (messages || []).filter((m) => m.role !== 'system').map((m) => String(m.content || '')).join('\n\n');
    return text.replace(/## (?:Directives to follow|Writing examples|Reference material|Terms \(what|Approved language|From the Library)[^\n]*\n[\s\S]*?(?=\n## |\n---\n|$)/g, '');
  }
  /** v1.182: the second pass: the AI looks again at what it wrote that the case doesn't have. */
  function fixFactsMessages({ text = '', facts = [], material = '' } = {}) {
    return [
      { role: 'system', content: [
        'You check a law-enforcement report against the case material, and correct it.',
        '- The items listed under CHECK appear in the TEXT but were not found in the CASE MATERIAL.',
        '- For each one: if the CASE MATERIAL does support it (written another way), keep it. Otherwise replace it with [CONFIRM: what is needed].',
        '- Change nothing else: same wording, same order, same formatting.',
        '- Answer with the whole corrected text only: no introduction, no explanation.',
      ].join('\n') },
      { role: 'user', content: `CASE MATERIAL\n${material}\n\nCHECK\n${facts.map((f) => `- ${f}`).join('\n')}\n\nTEXT\n${text}` },
    ];
  }
  /** v1.182: what is still not in the case after the second pass, put in [CONFIRM: …] (never inside one already). */
  function markUnsupported(text, facts) {
    let out = String(text || '');
    const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const f of [...new Set(facts || [])].filter(Boolean).sort((a, b) => b.length - a.length)) {
      const parts = out.split(/(\[CONFIRM:[^\]]*\])/);
      out = parts.map((seg, i) => (i % 2 ? seg : seg.replace(new RegExp(`(^|[^\\w$])${esc(f)}(?![\\w])`, 'g'), (m, pre) => `${pre}[CONFIRM: ${f}]`))).join('');
    }
    return out;
  }

  /* ---------- v1.184: Timeline events from a report ---------- */
  const EVENTS_SCHEMA = {
    type: 'object',
    properties: { events: { type: 'array', items: { type: 'object', properties: {
      date: { type: 'string' }, time: { type: 'string' }, kind: { type: 'string', enum: ['buy', 'arrest', 'court', 'event'] },
      title: { type: 'string' }, suspect: { type: 'string' }, drug: { type: 'string' }, qty: { type: 'string' }, unit: { type: 'string' },
      paid: { type: 'string' }, quote: { type: 'string' },
    }, required: ['date', 'kind', 'title', 'quote'] } } },
    required: ['events'],
  };
  /** The request: each dated event of the report, with the sentence it comes from. */
  function eventsMessages(text, { suspects = [] } = {}) {
    return [
      { role: 'system', content: [
        'You read a law-enforcement report and list its dated events for a case timeline, as JSON.',
        '- One event per thing that happened at a date (and time, when given): a buy, an arrest, a court date, or another event (surveillance, a meeting, a search…).',
        '- date as YYYY-MM-DD; time as HH:MM (24-hour) or empty. Leave out anything without a date in the report.',
        '- title: a short summary, in the report\'s words. suspect: the person it is about, written as in SUSPECTS when it is one of them.',
        '- For a buy: drug, qty (a number), unit (g, oz, kg, pills…) and paid (dollars, a number), when the report says.',
        '- quote: the sentence of the report the event comes from, copied word for word.',
        '- Never invent events, dates or amounts.',
      ].join('\n') },
      { role: 'user', content: `${suspects.length ? `SUSPECTS\n${suspects.join('\n')}\n\n` : ''}REPORT\n${String(text || '').trim()}` },
    ];
  }
  const squash = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9$]+/g, ' ').trim();
  /** The AI's events, tidied and checked: a real date, the quote found in the report (verified). */
  function parseEvents(raw, source = '') {
    let list = raw;
    if (typeof raw === 'string') { try { list = JSON.parse(raw); } catch { list = null; } }
    list = list && Array.isArray(list.events) ? list.events : Array.isArray(list) ? list : [];
    const src = squash(source);
    const num = (v) => { const m = String(v == null ? '' : v).replace(/[$,\s]/g, '').match(/\d+(?:\.\d+)?/); return m ? m[0] : ''; };
    return list.map((e) => {
      const date = [...datesIn(e && e.date)][0] || '';
      const t = /^(\d{1,2}):(\d{2})/.exec(String((e && e.time) || '').trim());
      const kind = ['buy', 'arrest', 'court', 'event'].includes(e && e.kind) ? e.kind : 'event';
      const quote = String((e && e.quote) || '').trim();
      const ev = { date, time: t ? `${t[1].padStart(2, '0')}:${t[2]}` : '', kind, title: String((e && e.title) || '').trim().slice(0, 160), suspect: String((e && e.suspect) || '').trim().slice(0, 120), quote,
        verified: !!quote && squash(quote).length > 12 && src.includes(squash(quote)) };
      if (kind === 'buy') Object.assign(ev, { drug: String(e.drug || '').trim().slice(0, 60), qty: num(e.qty), unit: String(e.unit || '').trim().slice(0, 12) || 'g', paid: num(e.paid) });
      return ev;
    }).filter((e) => e.date && e.title);
  }
  /** The same event already on the timeline: same date and kind, and the same amount paid or a title with the same words. */
  function sameEvent(a, b) {
    if (!a || !b || a.date !== b.date || (a.kind || 'event') !== (b.kind || 'event')) return false;
    if (a.kind === 'buy' && a.paid && b.paid && Number(a.paid) === Number(b.paid)) return true;
    const A = new Set(squash(a.title).split(' ').filter((w) => w.length > 2)); const B = squash(b.title).split(' ').filter((w) => w.length > 2);
    const shared = B.filter((w) => A.has(w)).length;
    return shared >= Math.max(2, Math.ceil(Math.min(A.size, B.length) * 0.6));
  }
  /** One answer as JSON (Ollama's structured output). */
  async function chatJSON({ base, model, messages, schema, signal, fetchImpl, numCtx = AI.DEFAULT_CTX }) {
    fetchImpl = fetchImpl || ((...a) => globalThis.fetch(...a));
    const res = await fetchImpl(`${base}/api/chat`, { method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: false, format: schema, keep_alive: keepAlive(), options: { temperature: 0, seed: 7, num_ctx: numCtx } }) });
    if (!res.ok) throw new Error(`AI engine: ${res.status}`);
    const data = await res.json();
    return JSON.parse(cleanEdit((data.message && data.message.content) || '{}'));
  }

  /** Review a report for consistency (Reports → Review). math: the arithmetic check's findings as text. */
  function reviewMessages(text, { facts = '', math = '' } = {}) {
    return [
      { role: 'system', content: [
        'You review a law-enforcement report before it is filed. Report problems only; do not rewrite the report.',
        'Check: names spelled the same way throughout; dates, times and the order of events agree; the same amounts, weights, exhibit numbers and case numbers everywhere; totals that add up (money especially); statements that contradict each other or the case details; missing who/what/when/where; leftover [CONFIRM: ...] markers.',
        'Answer as a short Markdown list, one problem per line, quoting the words concerned. If you find nothing, say "No problems found." Never invent facts.',
      ].join('\n') },
      { role: 'user', content: `${facts ? `CASE DETAILS\n${facts}\n\n` : ''}${math ? `ARITHMETIC CHECK (already done by CaseVault)\n${math}\n\n` : ''}REPORT\n\n${text}` },
    ];
  }

  /** Pick the most relevant passages for the draft (BM25, plus embeddings when available). */
  async function relevantPassages({ docs, query, engine, k = 14, fetchImpl }) {
    const passages = docs.flatMap((d) => AI.passagesOf(d));
    if (!passages.length) return [];
    const picked = T.createIndex(passages).search(query, k);
    if (engine && engine.embed && engine.base) {
      try {
        const post = async (input) => {
          // v1.185: kept on the SSD per passage (js/ai/embed-cache.js), worked out once per model.
          const cache = typeof window !== 'undefined' && window.CVEmbedCache;
          if (cache) return cache.embed(input, { base: engine.base, model: engine.embed, fetchImpl, keepAlive: keepAlive() });
          const res = await (fetchImpl || globalThis.fetch)(`${engine.base}/api/embed`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: engine.embed, input, keep_alive: keepAlive() }) });
          if (!res.ok) throw new Error(String(res.status));
          return (await res.json()).embeddings;
        };
        const [qv] = await post([query]);
        const vecs = [];
        for (let i = 0; i < passages.length; i += 32) vecs.push(...await post(passages.slice(i, i + 32).map((p) => p.text)));
        const cos = (a, b) => { let x = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { x += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return x / (Math.sqrt(na * nb) || 1); };
        const sem = passages.map((p, i) => ({ p, s: cos(qv, vecs[i]) })).sort((a, b) => b.s - a.s).slice(0, k).map((x) => x.p);
        for (const p of sem) if (!picked.some((q) => q.doc === p.doc && q.paragraph === p.paragraph && q.start === p.start)) picked.push(p);
      } catch { /* keyword search alone is fine */ }
    }
    // Keep document order so the model reads each report in sequence.
    return picked.slice(0, k * 2).sort((a, b) => a.doc - b.doc || a.paragraph - b.paragraph || a.start - b.start);
  }

  /** Stream a chat completion; onText(chunk) receives the text as it arrives. Returns the full text. */
  async function streamChat({ base, model, messages, onText, signal, fetchImpl, numCtx = AI.DEFAULT_CTX }) {
    fetchImpl = fetchImpl || ((...a) => globalThis.fetch(...a));
    const res = await fetchImpl(`${base}/api/chat`, {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, keep_alive: keepAlive(), options: { temperature: 0.2, num_ctx: numCtx } }),
    });
    if (!res.ok || !res.body) {
      let msg = `${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* not JSON */ }
      throw new Error(`AI engine: ${msg}`);
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let full = '';
    const handle = (line) => {
      if (!line.trim()) return;
      const obj = JSON.parse(line);
      if (obj.error) throw new Error(`AI engine: ${obj.error}`);
      const piece = obj.message && obj.message.content;
      if (piece) { full += piece; onText(piece); }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, nl)); buf = buf.slice(nl + 1); }
    }
    handle(buf);
    return full;
  }

  const api = { POLISH_MODES, PC_RULES, polishPieces, polishMessages, polishLength, polishCtx, fitMaterial, fullerMessages, wordCount, droppedFacts, EVENTS_SCHEMA, eventsMessages, parseEvents, sameEvent, chatJSON, SECTION_PLANS, sectionPlan, factsOnly, fixFactsMessages, markUnsupported, EDIT_PROMPTS, editMessages, cleanEdit, datesIn, newFacts, contactLines, rephraseMessages, reviewMessages, DEA_STANDARD, KEEP_ALIVE: AI.KEEP_ALIVE, keepAlive, fastModel, numCtxForModel, isSmallModel, suggest, suggestPrompt, draftMessages, relevantPassages, streamChat, DRAFT_RULES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CVCopilot = api;
})(this);
