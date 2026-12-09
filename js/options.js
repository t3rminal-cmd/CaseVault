/* CaseVault — Menu → Options and Menu → Contact Dev.
 *
 * Options:
 *   Display   zoom and brightness for this PC (kept in the browser like the theme: a display
 *             preference, never case data).
 *             v1.132: Saving While You Type, when typed changes are written to the SSD on this PC.
 *   Dev Tools "Document Anonymizer" (was "Make it fictitious"): takes a real template, report or reference and swaps the
 *             personal details (names, phone numbers, addresses, dates of birth, case numbers…)
 *             for made-up fillers such as John Doe and 555-0100, so it can be kept as a template or
 *             given to the AI in the Library. Rules first, then optionally the local AI for anything
 *             they missed. Nothing leaves this computer.
 * Contact Dev: a bug report you send yourself, by email or through a web form.
 *
 * fictitious() is plain logic with no DOM, so the tests run it under Node.
 */
'use strict';

(function (root) {
  // Looked up when used: options.js loads early (for zoom and brightness), before js/secure/pii.js.
  const PIIMOD = typeof module !== 'undefined' && module.exports ? require('./secure/pii.js') : null;
  const PII = () => PIIMOD || root.CVPii;

  /* ---------- saving while you type (this PC, v1.132) ---------- */

  // When typed changes are written to the SSD: after a pause in typing (the default), or at most
  // every 5 or 30 minutes (for a slow PC). A page change, Ctrl+S, a lock, Power Off or closing the
  // window always writes them at once.
  const SAVE_KEY = 'casevault-save-every';
  const SAVE_CHOICES = [['pause', 'After a Pause', 'A moment after you stop typing. Recommended: the least to lose.'],
    ['5', 'Every 5 Minutes', 'At most once every 5 minutes while you type.'],
    ['30', 'Every 30 Minutes', 'At most once every 30 minutes. If the SSD is pulled out or the laptop loses power, up to 30 minutes of typing can be lost.']];
  function getSaveEvery() {
    try { const v = root.localStorage.getItem(SAVE_KEY); return SAVE_CHOICES.some(([k]) => k === v) ? v : 'pause'; } catch { return 'pause'; }
  }
  function setSaveEvery(v) {
    try { if (v === 'pause') root.localStorage.removeItem(SAVE_KEY); else root.localStorage.setItem(SAVE_KEY, v); } catch { /* this session only */ }
  }
  /** 0 for "after a pause", else the most milliseconds between saves. */
  const saveEveryMs = () => { const v = getSaveEvery(); return v === 'pause' ? 0 : Number(v) * 60e3; };

  /* ---------- display: zoom and brightness (this PC) ---------- */

  const ZOOM_KEY = 'casevault-zoom';
  const BRIGHT_KEY = 'casevault-brightness';
  const ZOOM = { min: 70, max: 160, step: 10 };
  const BRIGHT = { min: 50, max: 130, step: 5 };
  const clampTo = (v, r, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(r.max, Math.max(r.min, n)) : d; };
  const read = (k, r, d) => { try { const v = root.localStorage.getItem(k); return v == null ? d : clampTo(v, r, d); } catch { return d; } };
  const write = (k, v, d) => { try { if (v === d) root.localStorage.removeItem(k); else root.localStorage.setItem(k, String(v)); } catch { /* private window: this session only */ } };

  const getZoom = () => read(ZOOM_KEY, ZOOM, 100);
  // v1.153: Bigger Text: only the words grow (110% or 125%), not the boxes and pictures as with Zoom.
  const TEXT_KEY = 'casevault-text';
  const TEXT_SIZES = [100, 110, 125];
  const getTextSize = () => { const v = read(TEXT_KEY, { min: 100, max: 125 }, 100); return TEXT_SIZES.includes(v) ? v : 100; };
  const getBrightness = () => read(BRIGHT_KEY, BRIGHT, 100);
  // v1.195: how the case list on the left shows which folder each case belongs to (this PC).
  const SIDE_KEY = 'casevault-sidebar';
  const SIDE_CHOICES = [
    ['tree', 'Tree', 'Like File Explorer: thin lines run from each folder to the cases in it, with no boxes. The default (v1.196).'],
    ['boxes', 'Boxes', 'The look before v1.196: each folder and case in its own box.'],
    ['color', 'Color-Coded', 'Each Mission gets its own color; its cases carry the same color stripe. General Files is gray.'],
    ['labels', 'Labeled Sections', 'Folders are solid header bars, and each case shows a small tag naming its folder.'],
  ];
  const getSideStyle = () => { try { const v = root.localStorage.getItem(SIDE_KEY); return SIDE_CHOICES.some(([k]) => k === v) ? v : 'tree'; } catch { return 'tree'; } };

  // Zoom scales the whole page; brightness darkens or lightens it. Dialogs sit above the page in
  // the browser's top layer, so they get the same brightness filter themselves (css: .bright-adjusted).
  function applyDisplay() {
    const doc = root.document;
    if (!doc) return;
    const html = doc.documentElement;
    const z = getZoom();
    html.style.zoom = z === 100 ? '' : String(z / 100);
    // A zoomed page counts viewport units zoomed too (100vh becomes 125% of the window at 125%), so
    // boxes sized to the window (the PDF viewer, the Vault, the chat) are divided back by this (v1.24).
    const zoomWorks = !!(root.CSS && CSS.supports && CSS.supports('zoom', '1.25'));
    if (z === 100 || !zoomWorks) html.style.removeProperty('--z'); else html.style.setProperty('--z', String(z / 100));
    const t = getTextSize();
    if (t === 100) html.removeAttribute('data-text'); else html.setAttribute('data-text', String(t));
    const side = getSideStyle();
    html.setAttribute('data-side', side); // v1.196: Tree unless another style is picked
    const b = getBrightness();
    html.style.setProperty('--cv-brightness', String(b / 100));
    html.classList.toggle('bright-adjusted', b !== 100);
    let veil = doc.getElementById('cv-brightness');
    if (b !== 100 && !veil && doc.body) {
      veil = doc.createElement('div');
      veil.id = 'cv-brightness';
      veil.setAttribute('aria-hidden', 'true');
      doc.body.append(veil);
    }
    if (veil) veil.hidden = b === 100;
  }
  const setZoom = (v) => { write(ZOOM_KEY, clampTo(v, ZOOM, 100), 100); applyDisplay(); };
  const setBrightness = (v) => { write(BRIGHT_KEY, clampTo(v, BRIGHT, 100), 100); applyDisplay(); };
  const setSideStyle = (v) => {
    try { if (v === 'tree' || !SIDE_CHOICES.some(([k]) => k === v)) root.localStorage.removeItem(SIDE_KEY); else root.localStorage.setItem(SIDE_KEY, v); } catch { /* this session only */ }
    applyDisplay();
    // the case list lines its counts up again for the new style
    if (root.dispatchEvent && root.CustomEvent) root.dispatchEvent(new CustomEvent('cv-side-style', { detail: getSideStyle() }));
  };
  const setTextSize = (v) => { write(TEXT_KEY, TEXT_SIZES.includes(Number(v)) ? Number(v) : 100, 100); applyDisplay(); };

  /* ---------- Dev Tools: make a document fictitious ---------- */

  const NAMES = [['John', 'Doe'], ['Jane', 'Doe'], ['Richard', 'Roe'], ['Mary', 'Major'], ['John', 'Public'], ['Jane', 'Smith'], ['James', 'Brown'], ['Linda', 'Green'], ['Robert', 'White'], ['Susan', 'Black']];
  const STREETS = ['Main Street', 'Oak Avenue', 'Maple Drive', 'Elm Street', 'Cedar Lane', 'Pine Road'];
  const pad = (n, w) => String(n).padStart(w, '0');

  // A made-up name shaped like the real one: "DOE, John", "JOHN DOE", "Doe" or "John Doe".
  function fakeName(value, i) {
    const [first, last] = NAMES[i % NAMES.length];
    const suffix = i >= NAMES.length ? ` ${Math.floor(i / NAMES.length) + 1}` : '';
    const v = String(value).trim();
    const caps = (w) => w === w.toUpperCase() && /[A-Z]/.test(w);
    if (/,/.test(v)) {
      const [l, f] = v.split(',').map((x) => x.trim());
      return `${caps(l) ? last.toUpperCase() : last}${suffix}, ${caps(f || '') ? first.toUpperCase() : first}`;
    }
    const out = /\s/.test(v) ? `${first} ${last}${suffix}` : `${last}${suffix}`;
    return caps(v) ? out.toUpperCase() : out;
  }
  // Ranks and roles in front of a name are kept: "Det. Alex Sample" -> "Det. John Doe".
  const TITLE_RE = /^((?:Mr|Mrs|Ms|Miss|Dr|Det|Detective|Officer|Ofc|Sgt|Sergeant|Lt|Lieutenant|Capt|Captain|Cpl|Corporal|Agent|SA|TFO|Deputy|Trooper|Inv|Investigator|Chief|Judge|Suspect|Victim|Witness|Defendant|Subject|Complainant)\.?\s+)/i;
  const splitTitle = (v) => { const m = TITLE_RE.exec(String(v)); return m ? [m[1], String(v).slice(m[1].length)] : ['', String(v)]; };
  const nameWords = (v) => String(v).toLowerCase().match(/[a-z][a-z'-]*/g) || [];

  // type -> (value, n) where n counts the different values of that type seen so far.
  const FILLERS = {
    ssn: () => '000-00-0000',
    card: () => '0000 0000 0000 0000',
    bank: () => '000000000',
    dob: (v, n) => `01/${pad((n % 28) + 1, 2)}/1980`,
    dl: (v, n) => `D000-0000-${pad(n + 1, 4)}`,
    passport: (v, n) => `X0000000${n % 10}`,
    casenum: (v, n) => `0000-${pad(n + 1, 5)}`,
    phone: (v, n) => `(555) 555-${pad(100 + n, 4)}`,
    email: (v, n) => { const [f, l] = NAMES[n % NAMES.length]; return `${f}.${l}@example.com`.toLowerCase(); },
    address: (v, n) => `${100 + n * 11} ${STREETS[n % STREETS.length]}, Anytown, ST 00000`,
    plate: (v, n) => `ABC${pad(1000 + n, 4)}`,
    vin: (v, n) => `1FAKEVIN0000${pad(n + 1, 5)}`,
    ip: (v, n) => `192.0.2.${(n % 250) + 1}`,
  };

  /**
   * v1.163: what the Document Anonymizer finds in a text. known: names or terms to catch (strings),
   * always replaced. Names found anywhere are looked for everywhere, so "Alex Sample" also catches
   * "ALEX SAMPLE", "SAMPLE, Alex" and "Sample" later in the text; those stay guessed names (type
   * person), which a person may choose to keep.
   */
  function anonFindings(text, { known = [] } = {}) {
    const s = String(text || '');
    const asKnown = (list) => list.filter(Boolean).map((v) => ({ value: v, type: 'known' }));
    const first = PII().scan(s, { known: asKnown(known) });
    const names = first.filter((f) => f.type === 'person').map((f) => splitTitle(f.value.trim())[1]).filter((v) => /\s/.test(v));
    return PII().scan(s, { known: [...asKnown(known), ...names.map((v) => ({ value: v, type: 'person' }))] });
  }

  /** v1.163: what a person may keep in the Anonymizer: anything but critical details and known terms. */
  const canKeep = (f) => f.level !== 'critical' && f.type !== 'known';
  /** The same value written the same way, for keeping every mention of it at once. */
  const keyOf = (f) => String(f.value).toLowerCase().replace(/\s+/g, ' ').trim();

  /**
   * Swap personal details for fillers. The same real value always gets the same filler, so the
   * document still reads consistently. known: extra names or terms to catch (strings).
   * v1.163: findings (from anonFindings) and skip (their indexes to leave as they are; only those
   * canKeep allows) can be given, for the Anonymizer's preview.
   * Returns { text, replaced, map: [{ type, label, from, to }] }.
   */
  function fictitious(text, { known = [], findings = null, skip = new Set() } = {}) {
    const s = String(text || '');
    if (!findings) findings = anonFindings(s, { known });
    const seen = new Map(); // "type:value" -> filler
    const counts = {};
    // People: "Casey Placeholder", "PLACEHOLDER, Casey" and "Placeholder" are the same person.
    const people = [];
    const personOf = (value) => {
      const w = nameWords(value);
      let p = people.find((x) => w.every((k) => x.has(k)) || [...x].every((k) => w.includes(k)));
      if (!p) { p = new Set(w); p.n = people.length; people.push(p); } else w.forEach((k) => p.add(k));
      return p.n;
    };
    const map = [];
    let out = '';
    let at = 0;
    let replaced = 0;
    for (const [i, f] of findings.entries()) {
      if (f.index < at) continue;
      if (skip.has(i) && canKeep(f)) continue;
      replaced++;
      const kind = f.type === 'known' || f.type === 'person' ? 'name' : f.type;
      // Names keep their own shape (ALEX SAMPLE -> JOHN DOE), so their key keeps the case.
      const key = `${kind}:${kind === 'name' ? f.value.replace(/\s+/g, ' ') : f.value.toLowerCase().replace(/\s+/g, ' ')}`;
      let to = seen.get(key);
      if (!to) {
        if (kind === 'name') { const [title, name] = splitTitle(f.value); to = title + fakeName(name, personOf(name)); }
        else {
          const n = counts[kind] || 0;
          counts[kind] = n + 1;
          to = (FILLERS[kind] || (() => `[${PII().TYPES[f.type].tag}]`))(f.value, n);
        }
        seen.set(key, to);
        map.push({ type: f.type, label: PII().TYPES[f.type].label, from: f.value, to });
      }
      // Keep a full stop or comma the match took with it.
      const tail = (/[.,;:]$/.exec(f.value) || [''])[0];
      out += s.slice(at, f.index) + to + (tail && !to.endsWith(tail) ? tail : '');
      at = f.index + f.length;
    }
    out += s.slice(at);
    return { text: out, replaced, map };
  }

  // v1.163: how the Anonymizer replaces what it finds: made-up people and numbers (the default, as
  // before), or one of the redaction styles of js/secure/pii.js.
  const ANON_STYLES = [['fictitious', 'Fictitious (John Doe)'], ['placeholder', 'Placeholder [NAME_1]'], ['redacted', 'REDACTED'], ['blackbar', 'Black Bar ████'], ['initials', 'Initials J. D.']];

  /**
   * v1.163: one pass of the Anonymizer: find, leave out what the person keeps (kept: Set of keyOf
   * values), and replace in the chosen style. Returns { findings, skip, text, replaced, map }.
   */
  function anonymize(text, { known = [], style = 'fictitious', kept = new Set() } = {}) {
    const findings = anonFindings(text, { known });
    const skip = new Set(findings.map((f, i) => (canKeep(f) && kept.has(keyOf(f)) ? i : -1)).filter((i) => i >= 0));
    if (style === 'fictitious') return { findings, skip, ...fictitious(text, { known, findings, skip }) };
    const r = PII().redact(text, findings, { skip, style, canSkip: canKeep });
    return { findings, skip, text: r.text, replaced: r.replaced, map: [] };
  }

  // The local AI's second pass: the rules can miss names and places, especially in unusual layouts.
  const AI_PROMPT = [
    'You rewrite law-enforcement documents so they contain no real personal information, for use as templates and writing examples.',
    'Replace every remaining real person name, nickname, street address, phone number, email address, date of birth, ID number, licence plate, VIN, business name tied to a person, and case or report number with obviously fictitious fillers (John Doe, Jane Roe, 123 Main Street, Anytown, (555) 555-0100, john.doe@example.com, 01/01/1980, 0000-00000).',
    'Keep everything else exactly as it is: the structure, headings, wording, legal language, officer titles, agency form names, and any {{placeholders}} or [CONFIRM: …] markers.',
    'Keep fillers consistent: the same real person always becomes the same fictitious person.',
    'Output only the rewritten document, with no comments before or after.',
  ].join('\n');

  /* ---------- the dialogs ---------- */

  let ui = null;

  function open(kit) {
    ui = kit;
    const { h, openDialog } = ui;
    return openDialog((close) => {
      const tabs = [['display', 'Display', 'zoom-in'], ['dev', 'Dev Tools', 'terminal']];
      const panels = { display: displayPanel(), dev: devPanel() };
      const tabBar = h('div', { class: 'opt-tabs', role: 'tablist' });
      const body = h('div', { class: 'opt-body' });
      const show = (key) => {
        for (const b of tabBar.children) { const on = b.dataset.key === key; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); }
        body.replaceChildren(panels[key]);
      };
      tabs.forEach(([key, label, icon]) => tabBar.append(h('button', { class: 'opt-tab', type: 'button', role: 'tab', 'data-key': key, icon, onclick: () => show(key) }, label)));
      show('display');
      return h('div', { class: 'options-form' },
        // v1.57: a header like the other boxes: icon tile, title and a line under it.
        h('div', { class: 'opt-head' },
          h('span', { class: 'opt-head-icon', 'aria-hidden': 'true' }, ui.icon('sliders2')),
          h('div', { class: 'opt-head-text' }, h('h2', {}, 'Options'), h('p', { class: 'muted small' }, 'How CaseVault looks on this PC, and tools for templates.')),
          h('div', { class: 'spacer' }), h('button', { class: 'btn primary', type: 'button', icon: 'check2', onclick: () => close() }, 'Done')),
        tabBar, body);
    });
  }

  function slider(label, range, value, fmt, onInput, tip) {
    const { h } = ui;
    const input = h('input', { type: 'range', min: range.min, max: range.max, step: range.step, value, 'aria-label': label });
    const out = h('output', { class: 'opt-value' }, fmt(value));
    const set = (v) => { input.value = v; out.textContent = fmt(Number(v)); onInput(Number(v)); };
    input.addEventListener('input', () => set(input.value));
    const minus = h('button', { class: 'icon-btn', type: 'button', title: `Less`, onclick: () => set(Math.max(range.min, Number(input.value) - range.step)) }, ui.icon('dash-lg'), h('span', { class: 'sr-only' }, `${label}: less`));
    const plus = h('button', { class: 'icon-btn', type: 'button', title: `More`, onclick: () => set(Math.min(range.max, Number(input.value) + range.step)) }, ui.icon('plus-lg'), h('span', { class: 'sr-only' }, `${label}: more`));
    const reset = h('button', { class: 'btn small ghost', type: 'button', onclick: () => set(100) }, 'Reset');
    return h('div', { class: 'opt-row', title: tip }, h('span', { class: 'opt-label' }, label), minus, input, plus, out, reset);
  }
  /** v1.57: a setting in its own card: an icon tile, the name and what it does, then the slider. */
  function card(icon, title, sub, row) {
    const { h } = ui;
    return h('div', { class: 'opt-card' },
      h('div', { class: 'opt-card-head' }, h('span', { class: 'opt-card-icon', 'aria-hidden': 'true' }, ui.icon(icon)),
        h('div', {}, h('strong', {}, title), h('span', { class: 'muted small block' }, sub))),
      row);
  }

  function displayPanel() {
    const { h } = ui;
    return h('section', { class: 'opt-panel' },
      card('zoom-in', 'Zoom', 'Everything in CaseVault bigger or smaller. Ctrl + and Ctrl − in the browser do the same.',
        slider('Zoom', ZOOM, getZoom(), (v) => `${v}%`, setZoom, 'Makes everything in CaseVault bigger or smaller.')),
      textCard(),
      sideCard(),
      card('sun-fill', 'Brightness', 'Darker or lighter, for example in a dark room at night.',
        slider('Brightness', BRIGHT, getBrightness(), (v) => `${v}%`, setBrightness, 'Darkens or lightens CaseVault.')),
      saveCard(),
      h('p', { class: 'muted small explain' }, 'Kept in this browser on this PC, like the theme. Each PC has its own. Nothing about your cases is stored here.'));
  }

  /** v1.153: Bigger Text: Normal, 110% or 125% (this PC). */
  function textCard() {
    const { h } = ui;
    const btns = TEXT_SIZES.map((n) => h('button', { class: 'btn small opt-choice', type: 'button', role: 'radio', 'data-size': String(n), onclick: () => pick(n) }, n === 100 ? 'Normal' : `${n}%`));
    function pick(n) {
      setTextSize(n);
      for (const b of btns) { const on = Number(b.dataset.size) === getTextSize(); b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
    }
    pick(getTextSize());
    return card('type-bold', 'Bigger Text', 'Only the words get bigger; the layout stays as it is. Zoom makes everything bigger.',
      h('div', { class: 'opt-row opt-choices', role: 'radiogroup', 'aria-label': 'Text size' }, ...btns));
  }

  /** v1.195: Sidebar Style: four ways to show which folder a case belongs to, each with a small picture. */
  function sideCard() {
    const { h } = ui;
    const note = h('span', { class: 'muted small block opt-side-note' });
    const mini = (k) => h('span', { class: `side-prev side-prev-${k}`, 'aria-hidden': 'true' },
      h('span', { class: 'sp-f' }), h('span', { class: 'sp-c' }), h('span', { class: 'sp-c' }), h('span', { class: 'sp-f sp-f2' }), h('span', { class: 'sp-c sp-c2' }));
    const btns = SIDE_CHOICES.map(([k, label, tip]) => h('button', { class: 'btn small opt-choice side-choice', type: 'button', role: 'radio', 'data-side': k, title: tip, onclick: () => pick(k) }, mini(k), h('span', {}, label)));
    function pick(k) {
      setSideStyle(k);
      for (const b of btns) { const on = b.dataset.side === getSideStyle(); b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
      note.textContent = SIDE_CHOICES.find(([x]) => x === getSideStyle())[2];
    }
    pick(getSideStyle());
    return card('diagram-3-fill', 'Sidebar Style', 'How the case list on the left shows which folder each case belongs to. Try each one: the list changes at once.',
      h('div', {}, h('div', { class: 'opt-row opt-choices side-choices', role: 'radiogroup', 'aria-label': 'Sidebar style' }, ...btns), note));
  }

  /** v1.132: when typed changes are written to the SSD (this PC). */
  function saveCard() {
    const { h } = ui;
    const note = h('span', { class: 'muted small block opt-save-note' });
    const btns = SAVE_CHOICES.map(([k, label, tip]) => h('button', { class: 'btn small opt-choice', type: 'button', role: 'radio', 'data-key': k, title: tip, onclick: () => pick(k) }, label));
    function pick(k) {
      setSaveEvery(k);
      for (const b of btns) { const on = b.dataset.key === k; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); }
      note.textContent = SAVE_CHOICES.find(([x]) => x === k)[2];
    }
    pick(getSaveEvery());
    return h('div', { class: 'opt-card' },
      h('div', { class: 'opt-card-head' }, h('span', { class: 'opt-card-icon', 'aria-hidden': 'true' }, ui.icon('hdd-fill')),
        h('div', {}, h('strong', {}, 'Saving While You Type'), h('span', { class: 'muted small block' }, 'When typed changes are written to the SSD. Changing page, Ctrl+S, locking, Power Off or closing CaseVault always saves at once.'))),
      h('div', { class: 'opt-row opt-choices', role: 'radiogroup', 'aria-label': 'Saving while you type' }, ...btns), note);
  }

  function devPanel() {
    const { h, toast } = ui;
    // v1.28: Document Anonymizer. The original on top (bigger), the anonymized text under it; one
    // Anonymize button runs the rules and then, when it's running, the local AI over the result
    // (then the rules once more). Everything runs on this PC: the AI is Ollama on 127.0.0.1.
    const src = h('textarea', { class: 'dev-src', rows: 12, placeholder: 'Paste text here, or drop a file above.', 'aria-label': 'Original text' });
    const outBox = h('textarea', { class: 'dev-out', rows: 10, placeholder: 'The anonymized version appears here.', 'aria-label': 'Fictitious text' });
    const extra = h('input', { type: 'text', placeholder: 'Other names to replace, separated by commas', 'aria-label': 'Other names to replace', title: 'Names the rules might not recognise, such as nicknames or one-word names.' });
    const report = h('div', { class: 'dev-report muted small', 'aria-live': 'polite' });
    const file = h('input', { type: 'file', hidden: true, accept: '.docx,.md,.txt' });
    const runBtn = h('button', { class: 'btn primary dev-btn', type: 'button', title: 'Swaps names, numbers and addresses for made-up ones. Nothing leaves this PC.' }, 'Anonymize');
    let ctrl = null;

    // v1.163: the style, and a live preview: what was found, colour-coded (critical red, high
    // orange, medium yellow). A click on a highlight keeps that detail (every mention of it) or
    // replaces it again; critical details and known names are always replaced.
    const styleSel = h('select', { 'aria-label': 'Style', class: 'anon-style' }, ANON_STYLES.map(([v, l]) => h('option', { value: v }, l)));
    const highlight = h('div', { class: 'anon-highlight', role: 'region', 'aria-label': 'What was found. Click a highlight to keep it or replace it.' });
    const stats = h('p', { class: 'muted small anon-stats', 'aria-live': 'polite' });
    const legend = h('div', { class: 'anon-legend small' }, ...[['critical', 'Critical: always replaced'], ['high', 'High'], ['medium', 'Medium'], ['skip', 'Kept']]
      .map(([k, l]) => h('span', { class: 'anon-key' }, h('mark', { class: `pii-${k}` }, 'Aa'), ` ${l}`)));
    const kept = new Set();
    let last = null;
    function preview() {
      if (ctrl) return; // the AI is writing the result
      if (!src.value.trim()) { highlight.replaceChildren(h('span', { class: 'muted' }, 'Paste some text or open a file, and what\'s found shows here.')); stats.textContent = ''; outBox.value = ''; return; }
      last = anonymize(src.value, { known: known(), style: styleSel.value, kept });
      const { findings, skip } = last;
      highlight.replaceChildren(...PII().segments(src.value, findings).map((g) => {
        if (!g.finding) return g.text;
        const f = g.finding;
        const keep = skip.has(g.i);
        const locked = !canKeep(f);
        const m = h('mark', { class: keep ? 'pii-skip' : `pii-${f.level}${locked ? ' pii-locked' : ''}`, tabindex: '0', role: 'button', 'aria-pressed': String(!keep),
          title: `${f.label}${locked ? ': always replaced' : keep ? ': kept. Click to replace it.' : ': replaced. Click to keep it.'}` }, g.text);
        const toggle = () => {
          if (locked) { toast(f.level === 'critical' ? 'A critical detail is always replaced.' : 'A known name is always replaced.', 'info', 3000); return; }
          const k = keyOf(f);
          if (kept.has(k)) kept.delete(k); else kept.add(k);
          preview();
        };
        m.addEventListener('click', toggle);
        m.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
        return m;
      }));
      outBox.value = last.text;
      const n = findings.length;
      const counts = Object.entries(PII().summarize(findings)).map(([t, c]) => `${c} ${PII().TYPES[t].label.toLowerCase()}`);
      stats.textContent = n ? `${n - skip.size} of ${n} replaced${skip.size ? ` (${skip.size} kept)` : ''}: ${counts.join(', ')}.` : 'Nothing personal was found. Read it through yourself.';
    }
    let timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(preview, 300); };
    src.addEventListener('input', later);
    extra.addEventListener('input', later);
    styleSel.addEventListener('change', preview);


    // v1.32: drop a Word (.docx), Markdown (.md) or text (.txt) file, or click to choose one.
    async function openFile(f) {
      if (!f) return;
      if (!/\.(docx|md|txt)$/i.test(f.name)) { toast('Drop a Word (.docx), Markdown (.md) or text (.txt) file.', 'error'); return; }
      try {
        if (/\.(txt|md)$/i.test(f.name)) src.value = await f.text();
        else {
          const r = await CVExtract.extract(f, f.name);
          src.value = r.paragraphs.map((p) => p.text).join('\n\n');
        }
        report.textContent = `Opened ${f.name}. Only the text is used; the file isn't changed.`;
        kept.clear();
        preview();
      } catch (err) { toast(`Could not read ${f.name}: ${err.message}`, 'error'); }
    }
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; openFile(f); });
    const drop = h('div', { class: 'dropzone dev-drop', tabindex: '0', role: 'button', 'aria-label': 'Open a file: drop a .docx, .md or .txt file, or press Enter to choose one' },
      h('strong', {}, 'Drop a file here'), ' (.docx, .md or .txt) or ', h('span', { class: 'link' }, 'choose one'));
    drop.addEventListener('click', () => file.click());
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } });
    for (const el of [drop, src]) {
      el.addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
      el.addEventListener('dragleave', () => drop.classList.remove('over'));
      el.addEventListener('drop', (e) => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); drop.classList.remove('over'); openFile(e.dataTransfer.files[0]); });
    }

    const known = () => {
      const k = extra.value.split(',').map((x) => x.trim()).filter(Boolean);
      const a = Vault.data && Vault.data.settings && Vault.data.settings.affiant;
      if (a) k.push(a.name, a.phone, a.email);
      for (const c of (Vault.data && Vault.data.cases) || []) k.push(c.client && c.client.length > 8 ? c.client : null);
      return k.filter(Boolean);
    };
    const swapsText = (r) => (r.map.length
      ? h('span', {}, `${r.replaced} detail${r.replaced === 1 ? '' : 's'} replaced: `, r.map.slice(0, 40).map((m, i) => h('span', { class: 'dev-swap' }, i ? ', ' : '', `${m.label.toLowerCase()} → ${m.to}`)), r.map.length > 40 ? ' …' : '')
      : r.replaced ? h('span', {}, `${r.replaced} detail${r.replaced === 1 ? '' : 's'} replaced.`)
        : h('span', {}, 'The rules found nothing personal.'));

    const idle = () => { ctrl = null; runBtn.textContent = 'Anonymize'; runBtn.classList.add('primary'); };
    runBtn.addEventListener('click', async () => {
      if (ctrl) { ctrl.abort(); return; }
      if (!src.value.trim()) { toast('Paste some text or open a file first.', 'error'); return; }
      // 1. The rules: instant (the preview already shows them).
      preview();
      const r = last;
      // v1.163: the AI's second pass writes made-up people, so it goes with the Fictitious style.
      if (styleSel.value !== 'fictitious') {
        report.replaceChildren(swapsText(r), ' The local AI\'s second look is used with the Fictitious style only. Read it through yourself.');
        return;
      }
      // 2. The local AI over the rules' result, when it's running.
      const Engine = root.CVChecks && root.CVChecks.Engine;
      if (Engine) await Engine.refresh().catch(() => {});
      const det = Engine && Engine.detected;
      const choice = Engine && Engine.choice();
      if (!det || !choice || !choice.model || !root.CVCopilot) {
        report.replaceChildren(swapsText(r), ' The local AI isn\'t running, so only the rules were used. Read it through yourself.');
        return;
      }
      ctrl = new AbortController();
      const my = ctrl;
      runBtn.textContent = 'Stop';
      runBtn.classList.remove('primary');
      report.replaceChildren(swapsText(r), ` Now the local AI (${CVAI.modelName(choice.model)}) is reading it…`);
      let text = '';
      try {
        const numCtx = CVCopilot.numCtxForModel(det, choice.model);
        await CVActivity.exclusive('draft', () => CVCopilot.streamChat({
          fetchImpl: Engine.fetchImpl(), base: det.base, model: choice.model, signal: my.signal, numCtx,
          messages: [{ role: 'system', content: AI_PROMPT }, { role: 'user', content: r.text }],
          onText: (piece) => { text += piece; outBox.value = text; },
        }), { label: 'Anonymizing…', model: CVAI.modelName(choice.model) });
        // 3. The rules once more over the AI's version, in case it put a real detail back.
        const again = anonymize(text, { known: known(), style: 'fictitious', kept });
        outBox.value = again.text;
        report.replaceChildren(swapsText(r), ` Checked with ${CVAI.modelName(choice.model)}. Read it through before you use it: neither the rules nor the AI are perfect.`);
      } catch (err) {
        if (!my.signal.aborted) toast(`The AI could not finish: ${err.message}`, 'error');
        ctrl = null;
        preview();
        report.replaceChildren(swapsText(r), my.signal.aborted ? ' Stopped: the rules\' version is shown.' : ' The AI could not finish: the rules\' version is shown.');
      } finally { idle(); }
    });

    const clear = () => {
      if (ctrl) ctrl.abort();
      src.value = ''; outBox.value = ''; extra.value = ''; name.value = ''; report.textContent = '';
      kept.clear();
      preview();
      src.focus();
    };
    const name = h('input', { type: 'text', class: 'dev-name', maxlength: 80, placeholder: 'Name: DEA 6 sample', 'aria-label': 'Name to save it under' });
    const text = () => { const t = outBox.value.trim(); if (!t) toast('Anonymize it first.', 'error'); return t; };
    const fileName = (ext) => `${(name.value.trim() || 'Anonymized document').replace(/\.(md|txt)$/i, '')}.${ext}`;
    const libFolder = (root.CVLibrary && root.CVLibrary.CATEGORIES[0] && root.CVLibrary.CATEGORIES[0].folder) || 'Report examples';

    preview();
    // v1.42: laid out as cards: the Anonymizer in numbered steps, the Emergency Purge apart below it.
    const step = (n, title, sub) => h('div', { class: 'dev-step-head' }, h('span', { class: 'dev-step-num', 'aria-hidden': 'true' }, String(n)), h('div', {}, h('strong', {}, title), h('span', { class: 'muted small block' }, sub)));
    return h('section', { class: 'opt-panel dev-panel' },
      h('div', { class: 'dev-card' },
      h('div', { class: 'dev-card-head' },
        h('span', { class: 'dev-card-icon', 'aria-hidden': 'true' }, ui.icon('incognito')),
        h('div', {}, h('h3', {}, 'Document Anonymizer', ui.betaTag ? ui.betaTag() : null), h('p', { class: 'muted small' }, 'Turns a real document into a fictitious one to keep as a template or give the AI to learn from. Runs on this PC only.'))),
      h('div', { class: 'dev-col dev-step' },
        step(1, 'Original', 'Drop a file or paste the text.'),
        drop, src, extra),
      h('div', { class: 'dev-col dev-step' },
        step(2, 'Review', 'Choose a style. Click a highlight to keep that detail; red ones are always replaced.'),
        h('label', { class: 'field anon-style-field' }, h('span', {}, 'Style'), styleSel),
        legend, highlight, stats),
      h('div', { class: 'dev-actions' },
        runBtn,
        h('button', { class: 'btn dev-btn', type: 'button', onclick: clear }, 'Clear')),
      report,
      h('div', { class: 'dev-col dev-step' },
        step(3, 'Result', 'Updates as you go. Read it through, edit if needed.'), outBox),
      file,
      h('div', { class: 'dev-col dev-step' }, step(4, 'Keep It', 'Name it, then copy it or save it.')),
      h('div', { class: 'dev-save' },
        name,
        h('button', { class: 'btn dev-btn', type: 'button', onclick: async () => { const t = text(); if (!t) return; try { await navigator.clipboard.writeText(t); toast('Copied.', 'success', 1500); } catch { toast('Could not copy.', 'error'); } } }, 'Copy'),
        h('button', { class: 'btn dev-btn', type: 'button', title: 'Save it to Vault → Templates on the SSD.', onclick: async () => {
          const t = text(); if (!t) return;
          const file = fileName('md');
          try { await ui.Save.track(`template:${file}`, () => Vault.saveTemplate(file, t)); toast(`Saved as the template "${file.replace(/\.md$/i, '')}".`, 'success'); } catch { /* reported by Save */ }
        } }, 'Save Template'),
        h('button', { class: 'btn dev-btn', type: 'button', title: 'Add it to the Library (Report Examples) so the AI can learn from it.', onclick: async () => {
          const t = text(); if (!t) return;
          try {
            const path = await ui.Save.track('library', () => Vault.saveLibraryFile(libFolder, fileName('md'), new Blob([t], { type: 'text/markdown' })));
            toast(`Added to the Library: ${path.replace(/\.md$/i, '')}`, 'success');
          } catch { /* reported by Save */ }
        } }, 'Add to Library')),
      h('p', { class: 'muted small explain' }, 'Detection is a safety net, not a guarantee. Read the result before you save it; anything you add to the Library is read by the AI.')),
      purgeSection());
  }

  /* ---------- Dev Tools: Emergency Purge (v1.28) ---------- */

  function purgeSection() {
    const { h, openDialog, toast } = ui;
    const go = async () => {
      if (!Vault.data) { toast('Open the vault first.', 'error'); return; }
      const ok = await openDialog((close) => {
        const word = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Type PURGE to confirm', placeholder: 'PURGE' });
        const btn = h('button', { class: 'btn danger', type: 'submit', disabled: true }, 'Purge Everything');
        word.addEventListener('input', () => { btn.disabled = word.value.trim() !== 'PURGE'; });
        return h('form', { class: 'form-grid purge-form', onsubmit: (e) => { e.preventDefault(); if (word.value.trim() === 'PURGE') close(true); } },
          h('h2', { class: 'span-2' }, 'Emergency Purge'),
          h('p', { class: 'span-2' }, 'Deletes everything CaseVault keeps on the SSD: every case and archived case with its files, drafts, notes, photos and timeline; the backups of vault.json; Ask AI chats; logs; templates; the Library; saved API keys; and vault.json. CaseVault\'s own settings in this browser are cleared too.'),
          h('p', { class: 'span-2 danger-text' }, 'There is no undo and no trash. Make sure you have what you need elsewhere.'),
          h('label', { class: 'field span-2' }, h('span', {}, 'Type PURGE to confirm'), word),
          h('div', { class: 'dialog-actions span-2' }, h('button', { class: 'btn', type: 'button', onclick: () => close(false) }, 'Cancel'), btn));
      });
      if (!ok) return;
      try {
        if (root.CaseVaultUI && root.CaseVaultUI.Save) await root.CaseVaultUI.Save.flushAll().catch(() => {});
        const r = await Vault.purgeAll();
        // This browser: CaseVault's preferences and the remembered SSD folder.
        try { root.localStorage.clear(); } catch { /* nothing kept */ }
        try { root.sessionStorage.clear(); } catch { /* nothing kept */ }
        try { if (typeof HandleStore !== 'undefined') await HandleStore.clear(); } catch { /* nothing kept */ }
        alert(r.failed.length
          ? `Purged, except: ${r.failed.join(', ')}. Delete those in File Explorer (CaseVault-Data on the SSD).`
          : 'Purged. CaseVault-Data on the SSD is now empty. CaseVault will start again.');
        // Start again at the folder screen (a hash change would draw the empty vault first).
        location.replace(location.pathname + location.search);
      } catch (err) { toast(`The purge stopped: ${err.message || err}. Run it again, or delete CaseVault-Data in File Explorer.`, 'error', 12000); }
    };
    // v1.42: a skull and crossbones on the left, so it can't be mistaken for anything else.
    return h('div', { class: 'purge-box' },
      h('span', { class: 'purge-skull', 'aria-hidden': 'true' }, ui.icon('skull-crossbones')),
      h('div', {}, h('strong', {}, 'Emergency Purge'), h('p', { class: 'small' }, 'Deletes all case data CaseVault keeps on the SSD, at once. There is no undo.')),
      h('button', { class: 'btn danger dev-btn purge-btn', type: 'button', onclick: go }, ui.icon('skull-crossbones'), h('span', {}, 'Emergency Purge')));
  }

  /* ---------- Contact Dev ---------- */

  function contactDev(kit) {
    ui = kit;
    const { h, openDialog, toast } = ui;
    const settings = (Vault.data && Vault.data.settings) || {};
    const about = [`CaseVault ${Vault.APP_VERSION || ''}`, navigator.userAgent.replace(/\s+/g, ' ').slice(0, 160), `Screen ${root.innerWidth}×${root.innerHeight}`, `Zoom ${getZoom()}%`].join('\n');
    const kind = h('select', { 'aria-label': 'Kind of message' }, ['Bug', 'Feature request', 'Question'].map((k) => h('option', { value: k }, k)));
    const subject = h('input', { type: 'text', maxlength: 120, placeholder: 'Short title: Files tab preview is blank', 'aria-label': 'Title' });
    const what = h('textarea', { rows: 6, placeholder: 'What happened? No case details.', 'aria-label': 'Description' });
    const includeAbout = h('input', { type: 'checkbox', checked: true });
    const email = h('input', { type: 'email', value: settings.devEmail || '', placeholder: 'developer@example.com', 'aria-label': 'Developer email' });
    const form = h('input', { type: 'url', value: settings.bugFormUrl || '', placeholder: CVLinks.BUG_REPORT_URL, 'aria-label': 'Bug report form address' });
    const saveContact = () => ui.Save.track('settings', () => Vault.updateSettings({ devEmail: email.value.trim(), bugFormUrl: form.value.trim() })).catch(() => {});
    email.addEventListener('change', saveContact);
    form.addEventListener('change', saveContact);

    const body = () => `${what.value.trim()}\n\n${includeAbout.checked ? `---\n${about}\n` : ''}`;
    const check = () => {
      const all = `${subject.value}\n${what.value}`;
      if (!what.value.trim()) { toast('Describe what happened first.', 'error'); return false; }
      const found = PII().scan(all, {}).filter((f) => f.level !== 'medium');
      if (found.length) { toast(`Take out the ${found[0].label.toLowerCase()} first: bug reports must not hold case details.`, 'error', 8000); return false; }
      return true;
    };
    return openDialog((close) => h('div', { class: 'contact-form' },
      h('h2', { icon: 'bug' }, 'Contact Dev'),
      h('p', { class: 'muted small explain' }, 'Report a bug or ask for a feature. The message opens in your email program or in the web form, where you check it and press Send yourself. Never include case details.'),
      h('div', { class: 'form-grid' },
        ui.field('Kind', kind), ui.field('Title', subject),
        ui.field('What happened', what, 'span-2'),
        h('label', { class: 'check-row small span-2', title: about }, includeAbout, h('span', {}, 'Include the app version, browser and screen size (no case data)'))),
      h('details', { class: 'contact-where' }, h('summary', {}, 'Where reports go'),
        h('div', { class: 'form-grid' }, ui.field('Developer email', email, '', 'Saved in vault.json. Used by "Email it".'), ui.field('Bug report form', form, '', 'The web address of your bug report form. Empty: the CaseVault issue page on GitHub.'))),
      h('div', { class: 'dialog-actions' },
        h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Cancel'),
        h('button', { class: 'btn', type: 'button', icon: 'box-arrow-up-right', title: 'Copies the report, then opens the form in a new browser tab. Paste it there.', onclick: async () => {
          if (!check()) return;
          const url = CVLinks.cleanUrl(form.value) || CVLinks.BUG_REPORT_URL;
          try { await navigator.clipboard.writeText(`${kind.value}: ${subject.value.trim()}\n\n${body()}`); } catch { /* the form can be filled by hand */ }
          const a = h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer' });
          a.click();
          toast('The report is copied. Paste it into the form.', 'success', 6000);
          close();
        } }, 'Open bug form'),
        h('button', { class: 'btn primary', type: 'button', icon: 'envelope', title: 'Opens a new email to the developer with the report filled in.', onclick: () => {
          if (!check()) return;
          const to = email.value.trim();
          if (!to) { toast('Add the developer\'s email under "Where reports go" first.', 'error'); return; }
          const href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(`[CaseVault ${kind.value}] ${subject.value.trim()}`)}&body=${encodeURIComponent(body())}`;
          h('a', { href }).click();
          close();
        } }, 'Email it'))));
  }

  const api = { fictitious, anonFindings, anonymize, canKeep, ANON_STYLES, AI_PROMPT, getZoom, getBrightness, setZoom, setBrightness, getTextSize, setTextSize, TEXT_SIZES, applyDisplay, open, contactDev, ZOOM, BRIGHT, getSaveEvery, setSaveEvery, saveEveryMs, SAVE_CHOICES, SIDE_CHOICES, getSideStyle, setSideStyle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.CVOptions = api;
    applyDisplay();
    if (root.document && !root.document.body) root.document.addEventListener('DOMContentLoaded', applyDisplay);
  }
})(this);
