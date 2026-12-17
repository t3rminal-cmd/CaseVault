/* CaseVault — the Narrative Helper (v1.186; side by side since v1.193): paste a narrative, or
 * pieces of several, on the left; the local AI writes the polished version on the right, as the
 * prompt at the top asks. v1.197: in its own floating window (the home page tile, the menu, or
 * #/narrative), so it keeps working while you use the rest of CaseVault.
 *   Prompt (top)   what the AI should do, with one-click modes: Polish, Combine Into One,
 *                  Affidavit: Cut the Fat, Keep the PC, Write From Notes, Tighten, Grammar Only, and
 *                  the prompts you kept as buttons
 *   Your Text      one narrative or several pieces (a line of --- between pieces)
 *   Polished       the AI's version, streamed in, editable. Under it: the key facts of your text it
 *                  left out (names, dates, times, amounts, weights), what it added that your text and
 *                  the case don't have ([CONFIRM: …]), and, for a warrant or subpoena, which of its
 *                  elements the text covers
 * v1.200: Summarize a Report and Combine Reports (the first two tabs; the modes above are Edit Text):
 * pasted reports come out as one summary in time order, in the third person, with somebody named for
 * every action (js/drafts/report-summary.js does the work and the checking).
 * Facts From a Case lets the AI use a case's facts too. Use as Your Text runs another pass on the
 * result; Back puts the version before it back. Open a Report brings a report in on the left; Save to
 * a Case saves the polished text in a case's Reports. Nothing is kept on this PC: the text stays in
 * this window's memory until it is saved to a case on the SSD, copied or the app is closed.
 */
'use strict';

(function (root) {
  let ui = null;
  const clean = (v) => String(v == null ? '' : v).trim();
  // What the page holds while the app is open (memory only, never on the PC's disk).
  const state = { caseId: '', behavior: '', kind: '', prompt: '', mode: 'polish', src: '', out: '', versions: [], opened: null,
    view: 'one', sum: null };
  /* v1.200: the summaries: the pasted reports, what was read from them and what you chose. */
  const newSum = () => ({ reports: [], length: 'standard', credit: null, like: null, key: '', read: null, picks: new Map(), mine: new Map(), put: new Set(), done: false, out: '', versions: [] });
  const blankReport = () => ({ text: '', number: '', author: '', date: '', own: {} });
  state.sum = newSum();
  const words = (t) => (clean(t).match(/\S+/g) || []).length;
  const openCases = () => (Vault.data.cases || []).filter((c) => !Vault.isArchived(c.id))
    .sort((a, b) => String(a.number || '').localeCompare(String(b.number || ''), undefined, { numeric: true }));
  const caseLabel = (c) => `${c.number || 'No case number'}${c.subject ? `, ${c.subject}` : ''}`;
  const caseOf = (id) => (id ? (Vault.data.cases || []).find((c) => c.id === id) || null : null);
  const Engine = () => CVChecks.Engine;
  const aiReady = () => Engine().status() === 'connected' && !!Engine().choice();
  const mine = () => (Array.isArray(Vault.data.settings.aiEditPrompts) ? Vault.data.settings.aiEditPrompts : []).filter((x) => x && clean(x.prompt));
  const modes = () => [...CVCopilot.POLISH_MODES, ...mine().map((x, i) => ({ id: `mine-${i}`, label: clean(x.label) || clean(x.prompt).slice(0, 24), prompt: clean(x.prompt), mine: true }))];
  /** "412 → 268 words, 35% shorter" */
  function lengthLine(src, out) {
    const a = words(src); const b = words(out);
    if (!b) return '';
    const pct = a ? Math.round((1 - b / a) * 100) : 0;
    return `${a} → ${b} word${b === 1 ? '' : 's'}${pct > 0 ? `, ${pct}% shorter` : pct < 0 ? `, ${-pct}% longer` : ''}`;
  }

  /** The page. */
  async function render(main) {
    const { h, toast, openDialog, confirmDialog } = ui;
    const I = ui.icon;
    if (state.caseId && !caseOf(state.caseId)) state.caseId = '';
    const settings = Vault.data.settings;
    const behaviors = root.CVLibrary ? CVLibrary.behaviorsOf(settings) : [];
    if (!state.behavior) state.behavior = root.CVLibrary ? CVLibrary.defaultBehaviorId(settings) : '';
    if (!state.prompt) state.prompt = CVCopilot.POLISH_MODES[0].prompt;
    let ctrl = null;
    if (state.view !== 'edit') return renderSummary(main);

    /* ---------- the prompt (top) ---------- */
    const prompt = h('textarea', { class: 'nh-prompt', rows: 2, maxlength: 1500, 'aria-label': 'What should the AI do?', placeholder: 'What should the AI do with your text? For example: "Combine these into one narrative in time order", "Cut it to one page for a search warrant affidavit"' });
    prompt.value = state.prompt;
    prompt.addEventListener('input', () => { state.prompt = prompt.value; state.mode = ''; drawChips(); });
    const chips = h('div', { class: 'nh-modes', role: 'group', 'aria-label': 'Modes' });
    function drawChips() {
      chips.replaceChildren(...modes().map((m) => h('span', { class: 'aie-chip-wrap' },
        h('button', { class: `btn small nh-mode${state.mode === m.id ? ' on' : ''}`, type: 'button', 'aria-pressed': String(state.mode === m.id), title: m.prompt, 'data-mode': m.id,
          onclick: () => { state.mode = m.id; state.prompt = m.prompt; prompt.value = m.prompt; drawChips(); } }, m.label),
        m.mine ? h('button', { class: 'icon-btn aie-chip-del', type: 'button', title: `Remove "${m.label}"`, onclick: async () => {
          await Vault.updateSettings({ aiEditPrompts: mine().filter((x) => clean(x.prompt) !== m.prompt) }).catch((err) => toast(err.message, 'error'));
          drawChips();
        } }, I('x-lg'), h('span', { class: 'sr-only' }, `Remove ${m.label}`)) : '')),
      h('button', { class: 'btn small ghost aie-keep', type: 'button', title: 'Keep what is in the box as a button (saved on the SSD)', onclick: async () => {
        const p = clean(prompt.value);
        if (!p) return toast('Type the prompt to keep first.', 'error');
        if (modes().some((m) => m.prompt === p)) return toast('That prompt is already a button.', 'info');
        await Vault.updateSettings({ aiEditPrompts: [...mine(), { label: p.length > 28 ? `${p.slice(0, 26).trim()}…` : p, prompt: p }] }).catch((err) => toast(err.message, 'error'));
        drawChips();
        return undefined;
      } }, 'Keep as a Button'));
    }
    drawChips();
    const caseSel = h('select', { class: 'nh-case', 'aria-label': 'Facts from a case' },
      h('option', { value: '' }, 'No case: only your text'),
      ...openCases().map((c) => h('option', { value: c.id, selected: c.id === state.caseId }, caseLabel(c))));
    caseSel.addEventListener('change', () => { state.caseId = caseSel.value; });
    const styleSel = h('select', { class: 'nh-style', 'aria-label': 'Writing style' },
      ...behaviors.map((b) => h('option', { value: b.id, selected: b.id === state.behavior }, b.name)));
    styleSel.addEventListener('change', () => { state.behavior = styleSel.value; });
    const kinds = root.CVLibrary ? CVLibrary.WARRANT_TYPES : [];
    const kindSel = h('select', { class: 'nh-kind', 'aria-label': 'Warrant or subpoena' },
      h('option', { value: '' }, 'None'), ...kinds.map((k) => h('option', { value: k.key, selected: k.key === state.kind }, k.label)));
    kindSel.addEventListener('change', () => { state.kind = kindSel.value; drawChecks(); });
    // v1.197: the button says Begin (Polish is one of the modes above).
    const goBtn = h('button', { class: 'btn primary nh-go', type: 'button', icon: 'magic', title: 'Begin: the AI writes its version of your text on the right, as the prompt asks (Ctrl+Enter)', onclick: () => polish() }, 'Begin');
    const stopBtn = h('button', { class: 'btn nh-stop', type: 'button', hidden: true, onclick: () => { if (ctrl) ctrl.abort(); } }, 'Stop');

    /* ---------- your text (left) and the polished version (right) ---------- */
    const src = h('textarea', { class: 'nh-src', 'aria-label': 'Your text', spellcheck: 'true', placeholder: 'Paste your narrative here. Several narratives or bodies of sentences are fine: put a line with --- between them, and Combine Into One makes them one.' });
    src.value = state.src;
    const out = h('textarea', { class: 'nh-out', 'aria-label': 'Polished', spellcheck: 'true', placeholder: 'The polished version appears here. You can change it here too.' });
    out.value = state.out;
    const srcCount = h('span', { class: 'nh-count muted small', 'aria-live': 'polite' });
    const outCount = h('span', { class: 'nh-count muted small', 'aria-live': 'polite' });
    const status = h('p', { class: 'nh-status small muted', role: 'status' });
    const flags = h('div', { class: 'nh-flags small' });
    const checks = h('div', { class: 'nh-checks small' });
    const backBtn = h('button', { class: 'btn small nh-back', type: 'button', icon: 'arrow-counterclockwise', title: 'Put the version before this one back on the right' }, 'Back');
    const openedLine = h('p', { class: 'nh-opened small muted' });
    const drawOpened = () => {
      const c = state.opened && caseOf(state.opened.caseId);
      openedLine.hidden = !c;
      openedLine.textContent = c ? `From ${caseLabel(c)}: "${state.opened.title}". Save to a Case can save over it.` : '';
    };
    const pieces = () => CVCopilot.polishPieces(src.value).length;
    const sync = () => {
      state.src = src.value; state.out = out.value;
      const n = pieces();
      srcCount.textContent = `${words(src.value)} word${words(src.value) === 1 ? '' : 's'}${n > 1 ? ` in ${n} pieces` : ''}`;
      outCount.textContent = lengthLine(src.value, out.value);
      backBtn.disabled = !state.versions.length;
    };
    src.addEventListener('input', sync);
    out.addEventListener('input', () => { sync(); drawChecks(); });
    const keys = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); polish(); } };
    src.addEventListener('keydown', keys); prompt.addEventListener('keydown', keys);
    sync(); drawOpened();

    /** Under the polished text: what it left out, what it added, and the warrant's elements. */
    let lastAdded = [];
    function drawChecks() {
      const text = out.value;
      const dropped = clean(text) && clean(src.value) ? CVCopilot.droppedFacts(src.value, text).filter((f) => !text.includes(`[CONFIRM: ${f}]`)) : [];
      const confirms = [...text.matchAll(/\[CONFIRM:\s*([^\]\n]*)\]/g)].map((m) => m[1].trim());
      flags.replaceChildren(
        dropped.length ? h('p', { class: 'nh-dropped' }, I('exclamation-triangle-fill'), h('span', {}, `Left out from your text (${dropped.length}): `), ...dropped.flatMap((x, i) => [i ? ', ' : '', h('mark', {}, x)]),
          h('span', { class: 'muted' }, '. Put back any that matter, or keep it out on purpose.')) : '',
        confirms.length ? h('p', { class: 'nh-confirm' }, I('exclamation-triangle-fill'), h('span', {}, `To check (${confirms.length}): `), ...confirms.flatMap((x, i) => [i ? ', ' : '', h('mark', {}, x)]),
          lastAdded.length ? h('span', { class: 'muted' }, '. Not in your text or the case, so the AI marked it.') : '') : '',
        clean(text) && !dropped.length && !confirms.length ? h('p', { class: 'nh-ok ok-text' }, '✓ Every name, date, time, amount and weight in your text is in the polished version.') : '');
      const kind = state.kind && root.CVLibrary ? CVLibrary.warrantType(state.kind) : null;
      if (!kind || !clean(text)) { checks.replaceChildren(); return; }
      const els = CVLibrary.elementCheck(text, state.kind);
      const missing = els.filter((e) => !e.found);
      checks.replaceChildren(h('p', {}, h('strong', {}, `${kind.label}: `), missing.length ? `${els.length - missing.length} of ${els.length} parts found. ` : `all ${els.length} parts found. `,
        ...els.map((e) => h('span', { class: `nh-el ${e.found ? 'found' : 'missing'}`, title: e.found ? 'Found in the text' : 'Not found: add it, or check it is there in other words' }, e.found ? '✓ ' : '✗ ', e.label))),
      h('p', { class: 'muted' }, 'This looks for the usual words only. It never judges whether probable cause is enough: that is yours and the prosecutor\'s call.'));
    }
    drawChecks();
    backBtn.addEventListener('click', () => {
      const prev = state.versions.pop();
      if (prev == null) return;
      out.value = prev; lastAdded = []; sync(); drawChecks();
      toast('The version before is back.', 'success', 2500);
    });

    /** Polish: the text on the left, as the prompt asks, onto the right. */
    async function polish() {
      if (ctrl) return;
      if (!clean(src.value)) { toast('Paste your text on the left first.', 'error'); src.focus(); return; }
      const instruction = clean(prompt.value);
      if (!instruction) { toast('Say what the AI should do in the box at the top, or pick a mode.', 'error'); prompt.focus(); return; }
      await Engine().refresh().catch(() => {});
      if (!aiReady()) { toast('The local AI engine is not connected. Start Start-CaseVault.bat on the CV-AI drive, then try again.', 'error', 8000); return; }
      const c = caseOf(state.caseId);
      const facts = c ? await CVAIEdit.material(c).catch(() => '') : '';
      const sb = root.CVLibrary ? CVLibrary.behaviorById(settings, state.behavior || CVLibrary.defaultBehaviorId(settings)) : null;
      const kind = state.kind && root.CVLibrary ? CVLibrary.warrantType(state.kind) : null;
      const mode = CVCopilot.POLISH_MODES.find((m) => m.id === state.mode);
      const affidavit = !!((mode && mode.affidavit) || (kind && kind.doc === 'affidavit' && /affidavit|probable cause|\bpc\b/i.test(instruction)));
      const bank = kind && root.CVLibrary ? CVLibrary.bankText(settings.languageBank, kind.key) : '';
      const glossary = root.CVTerms ? CVTerms.forText(src.value, facts) : '';
      // v1.194: the case material only as far as it fits next to your text and a full-length answer.
      const material = CVCopilot.fitMaterial([facts, bank ? `## Approved language (wording only, not facts)\n${bank}` : '', glossary].filter(Boolean).join('\n\n'), src.value);
      const length = CVCopilot.polishLength(src.value, state.mode, instruction);
      const before = out.value;
      ctrl = new AbortController();
      const my = ctrl;
      goBtn.disabled = true; stopBtn.hidden = false; out.readOnly = true;
      busy(true);
      status.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Writing…');
      const ch = Engine().choice(); const det = Engine().detected;
      const run = (messages, label, onText) => CVActivity.exclusive('draft', () => CVCopilot.streamChat({
        fetchImpl: Engine().fetchImpl(), base: det.base, model: ch.model, signal: my.signal, numCtx: CVCopilot.polishCtx(messages, length.words, CVAI.numCtxFor(ch.profile)), messages, onText,
      }), { label, model: CVAI.modelName(ch.model) });
      let raw = '';
      try {
        const messages = CVCopilot.polishMessages({ text: src.value, instruction, affidavit, material, behavior: sb ? sb.prompt : '', kind: kind ? kind.label : '', length });
        await run(messages, 'Polishing…', (piece) => { raw += piece; out.value = raw; });
        if (my.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
        let result = CVCopilot.cleanEdit(raw);
        // v1.194: too short (facts summarized away)? Ask once more for all of it, and keep the longer one.
        if (length.min && CVCopilot.wordCount(result) < length.min) {
          status.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ` That came out short (${CVCopilot.wordCount(result)} of ${length.words} words): writing it in full…`);
          let fuller = '';
          await run(CVCopilot.fullerMessages(messages, result, length), 'Writing in full…', (piece) => { fuller += piece; out.value = fuller; });
          if (my.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
          fuller = CVCopilot.cleanEdit(fuller);
          if (CVCopilot.wordCount(fuller) > CVCopilot.wordCount(result)) result = fuller;
          out.value = result;
        }
        // v1.182: a second look at what it added that your text and the case don't have.
        const sources = [src.value, facts, instruction];
        const added = CVCopilot.newFacts(result, ...sources);
        if (added.length) {
          status.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ` Checking ${added.length} fact${added.length === 1 ? '' : 's'} your text doesn't have…`);
          let fixed = '';
          try { await run(CVCopilot.fixFactsMessages({ text: result, facts: added, material: sources.filter(Boolean).join('\n\n') }), 'Checking facts…', (piece) => { fixed += piece; }); } catch (err) { if (my.signal.aborted) throw err; fixed = ''; }
          fixed = CVCopilot.cleanEdit(fixed);
          result = CVCopilot.markUnsupported(fixed || result, fixed ? CVCopilot.newFacts(fixed, ...sources) : added);
        }
        if (clean(before)) state.versions.push(before);
        out.value = result; lastAdded = added;
        status.textContent = `Done. ${lengthLine(src.value, result)}. Check every fact before you use it.`;
      } catch (err) {
        if (my.signal.aborted || (err && err.name === 'AbortError')) { out.value = before; status.textContent = 'Stopped: the polished text is as it was.'; } else { out.value = before; status.textContent = `The AI could not finish: ${err.message}`; }
      } finally {
        ctrl = null; goBtn.disabled = false; stopBtn.hidden = true; out.readOnly = false;
        busy(false, status.textContent);
        sync(); drawChecks();
      }
    }

    const useAsText = () => {
      if (!clean(out.value)) return toast('There is no polished text yet.', 'info');
      state.versions.push(out.value);
      src.value = out.value; sync(); drawChecks(); src.focus();
      return toast('The polished text is now on the left: choose a prompt and Polish again.', 'success', 4000);
    };
    const copy = async () => {
      if (!clean(out.value)) return toast('There is no polished text to copy yet.', 'info');
      try { await navigator.clipboard.writeText(out.value); toast('The polished text is copied.', 'success'); } catch { out.select(); toast('Press Ctrl+C to copy the selected text.', 'info'); }
      return undefined;
    };
    const clear = async () => {
      if (!clean(src.value) && !clean(out.value)) return;
      if (!(await confirmDialog({ title: 'Start Over?', message: 'This empties both sides. Anything not saved to a case or copied is gone.', confirmText: 'Start Over', danger: true }))) return;
      Object.assign(state, { src: '', out: '', versions: [], opened: null });
      render(main);
    };

    /** Bring in a report from the chosen case, on the left. */
    const openReport = async () => {
      const c = caseOf(state.caseId);
      if (!c) { toast('Choose the case first, under Facts From a Case.', 'error'); caseSel.focus(); return; }
      const list = (await Vault.listDrafts(c.id).catch(() => [])).filter((d) => !d.fromLinkChart);
      if (!list.length) { toast(`${caseLabel(c)} has no reports yet.`, 'info'); return; }
      const slug = await openDialog((close) => h('div', { class: 'nh-open-form' },
        h('h2', { icon: 'journal-text' }, `Open a Report From ${c.number || 'the Case'}`),
        h('div', { class: 'nh-report-list', role: 'list' }, ...list.map((d) => h('button', { class: 'nh-report', role: 'listitem', type: 'button', onclick: () => close(d.slug) },
          h('strong', {}, d.title), h('span', { class: 'muted small' }, ` · ${ui.fmtDateTime ? ui.fmtDateTime(d.updated) : d.updated}`)))),
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Cancel'))));
      if (!slug) return;
      const d = await Vault.readDraft(c.id, slug);
      if (!d) { toast('That report is no longer there.', 'error'); return; }
      if (clean(src.value) && !(await confirmDialog({ title: 'Replace Your Text?', message: `Your text on the left is replaced with "${d.meta.title}".`, confirmText: 'Open It' }))) return;
      src.value = d.body; state.opened = { caseId: c.id, slug, title: d.meta.title, meta: d.meta };
      if (d.meta.behavior) { state.behavior = d.meta.behavior; styleSel.value = d.meta.behavior; }
      sync(); drawOpened(); drawChecks();
    };

    const save = () => saveToCase(out.value, drawOpened);

    main.replaceChildren(h('div', { class: 'nh-page' }, tabs(main, () => !!ctrl),
      h('div', { class: 'nh-head' }, h('h1', { icon: 'journal-text' }, 'Narrative Helper')),
      h('p', { class: 'muted small nh-intro' }, 'Paste your text on the left, say what you want at the top, and click Begin: the AI writes its version on the right. It takes facts only from your text and the case you choose, and marks anything else [CONFIRM: …]. Nothing is kept on this PC: save it to a case or copy it before you close CaseVault.'),
      h('section', { class: 'nh-promptbar cv-boxed' },
        h('label', { class: 'field nh-prompt-field' }, h('span', {}, 'What Should the AI Do?'), prompt),
        chips,
        h('div', { class: 'nh-options' },
          h('label', { class: 'field' }, h('span', {}, 'Facts From a Case'), caseSel),
          behaviors.length ? h('label', { class: 'field' }, h('span', {}, 'Writing Style'), styleSel) : '',
          kinds.length ? h('label', { class: 'field' }, h('span', {}, 'Warrant or Subpoena'), kindSel) : '',
          h('div', { class: 'nh-go-row' }, stopBtn, goBtn))),
      status,
      h('div', { class: 'nh-cols' },
        h('section', { class: 'nh-col nh-left' },
          h('div', { class: 'nh-col-head' }, h('h2', {}, 'Your Text'), srcCount, h('span', { class: 'spacer' }),
            h('button', { class: 'btn small nh-open', type: 'button', icon: 'journal-text', title: 'Bring in a report from the case chosen above', onclick: openReport }, 'Open a Report'),
            h('button', { class: 'btn small nh-clear', type: 'button', icon: 'x-lg', onclick: clear }, 'Start Over')),
          src, openedLine),
        h('section', { class: 'nh-col nh-right' },
          h('div', { class: 'nh-col-head' }, h('h2', {}, 'Polished'), outCount, h('span', { class: 'spacer' }), backBtn),
          out,
          h('div', { class: 'nh-out-actions' },
            h('button', { class: 'btn nh-again', type: 'button', icon: 'arrow-left', title: 'Put the polished text on the left, for another pass', onclick: useAsText }, 'Use as Your Text'),
            h('button', { class: 'btn nh-copy', type: 'button', icon: 'clipboard2-check', onclick: copy }, 'Copy'),
            h('span', { class: 'spacer' }),
            h('button', { class: 'btn primary nh-save', type: 'button', icon: 'folder-plus', onclick: save }, 'Save to a Case')),
          flags, checks))));
    return undefined;
  }

  /** Save the polished text in a case's Reports. */
  async function saveToCase(value, drawOpened = () => {}, { title: named = 'Narrative', type: kindOf = '', fresh = false } = {}) {
    const opened = fresh ? null : state.opened; // a summary never saves over a report that was opened to edit
    const { h, toast, openDialog } = ui;
    const body = clean(value) ? value : '';
    if (!body) { toast('There is no text to save yet.', 'info'); return; }
    const cases = openCases();
    if (!cases.length) { toast('There is no open case to save it to.', 'error'); return; }
    const got = await openDialog((close) => {
      const sel = h('select', { name: 'case', 'aria-label': 'Case', required: true },
        ...cases.map((c) => h('option', { value: c.id, selected: c.id === (opened ? opened.caseId : state.caseId) }, caseLabel(c))));
      const title = h('input', { name: 'title', maxlength: 120, required: true, 'aria-label': 'Report title', value: opened ? opened.title : named });
      const over = h('input', { type: 'checkbox', checked: !!opened });
      const overRow = h('label', { class: 'check nh-over' }, over, ` Save over "${opened ? opened.title : ''}"`);
      const drawOver = () => { overRow.hidden = !opened || sel.value !== opened.caseId; };
      sel.addEventListener('change', drawOver); drawOver();
      return h('form', { class: 'nh-save-form', onsubmit: (e) => { e.preventDefault(); if (clean(title.value)) close({ id: sel.value, title: clean(title.value), over: !overRow.hidden && over.checked }); } },
        h('h2', { icon: 'folder-plus' }, 'Save to a Case'),
        h('p', { class: 'muted small' }, 'The text is saved in the case\'s Reports, on the SSD.'),
        h('label', { class: 'field' }, h('span', {}, 'Case'), sel),
        h('label', { class: 'field' }, h('span', {}, 'Title'), title),
        overRow,
        h('div', { class: 'dialog-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => close(null) }, 'Cancel'), h('button', { class: 'btn primary', type: 'submit' }, 'Save')));
    });
    if (!got) return;
    try {
      const slug = got.over ? opened.slug : await Vault.newDraftSlug(got.id, got.title);
      const meta = { ...(got.over ? opened.meta : { type: !fresh && state.kind && CVLibrary.warrantType(state.kind) && CVLibrary.warrantType(state.kind).doc === 'affidavit' ? 'affidavit' : kindOf || 'other' }), title: got.title, behavior: state.behavior || undefined };
      const saved = await Vault.saveDraft(got.id, slug, meta, body);
      if (!fresh) state.opened = { caseId: got.id, slug, title: got.title, meta: saved };
      drawOpened();
      const t = toast(`Saved in ${caseLabel(caseOf(got.id))} → Reports as "${got.title}".`, 'success', 8000);
      if (t) {
        const go = h('button', { class: 'toast-undo', type: 'button' }, 'Open It');
        go.addEventListener('click', () => { t.remove(); ui.go(got.id, 'reports', slug); });
        t.append(' ', go);
      }
    } catch (err) { toast(`Could not save: ${err.message}`, 'error'); }
  }

  /* ---------- v1.200: Summarize a Report, Combine Reports ---------- */
  const VIEWS = [['one', 'Summarize a Report', 'Paste one report: a shorter version in time order'], ['many', 'Combine Reports', 'Paste several reports: one summary of everything in them'], ['edit', 'Edit Text', 'Polish, tighten or rewrite your own text, as you ask']];
  function tabs(main, working) {
    const { h, toast } = ui;
    return h('div', { class: 'nh-tabs', role: 'group', 'aria-label': 'What to do' }, ...VIEWS.map(([id, label, title]) => h('button', { class: `btn nh-tab${state.view === id ? ' on' : ''}`, type: 'button', 'aria-pressed': String(state.view === id), 'data-view': id, title,
      onclick: () => { if (state.view === id) return; if (working()) { toast('Wait until the AI is done, or press Stop.', 'info'); return; } state.view = id; render(main); } }, label)));
  }
  /** You, as a report names its writer: title and last name, from My Profile. */
  const myName = () => { const a = Vault.data.settings.affiant || {}; return clean(a.name) ? `${clean(a.title)} ${clean(a.name).split(' ').pop()}`.trim() : ''; };

  function renderSummary(main) {
    const { h, toast, confirmDialog } = ui;
    const I = ui.icon;
    const R = root.CVReportSummary;
    const sum = state.sum;
    const many = state.view === 'many';
    let ctrl = null;
    while (sum.reports.length < (many ? 3 : 1)) sum.reports.push(blankReport());
    // One report has no source to tell apart; several do. Your own choice is kept.
    const credit = () => (sum.credit == null ? many : sum.credit);
    const using = () => (many ? sum.reports : sum.reports.slice(0, 1)).filter((r) => clean(r.text));

    /* ---------- the reports (left) ---------- */
    const list = h('div', { class: 'nh-reps' });
    const count = h('span', { class: 'nh-count muted small', 'aria-live': 'polite' });
    const outCount = h('span', { class: 'nh-count muted small', 'aria-live': 'polite' });
    const out = h('textarea', { class: 'nh-out', 'aria-label': 'Summary', spellcheck: 'true', placeholder: 'The summary appears here. You can change it here too.' });
    out.value = sum.out;
    const srcText = () => using().map((r) => r.text).join('\n');
    const sync = () => {
      sum.out = out.value;
      const n = using().length;
      count.textContent = `${words(srcText())} words${many ? ` in ${n} report${n === 1 ? '' : 's'}` : ''}`;
      outCount.textContent = lengthLine(srcText(), out.value);
      backBtn.disabled = !sum.versions.length;
    };
    function repBox(r, i) {
      const info = {};
      const field = (key, label, hint) => {
        const el = h('input', { type: 'text', maxlength: 80, value: key === 'date' && r.date ? R.fmtDate(r.date) : r[key], placeholder: hint, 'aria-label': `${label}, report ${i + 1}` });
        el.addEventListener('input', () => { r.own[key] = !!clean(el.value); r[key] = key === 'date' ? R.isoDate(el.value) : clean(el.value); });
        info[key] = el;
        return h('label', { class: 'field' }, h('span', {}, label), el);
      };
      const text = h('textarea', { class: 'nh-rep-text', 'aria-label': `Report ${i + 1}`, placeholder: many ? `Paste report ${i + 1} here.` : 'Paste the report here.' });
      text.value = r.text;
      text.addEventListener('input', () => {
        r.text = text.value;
        const found = R.reportHeader(r.text);
        // Written as "I" and no name in it: most likely your own report.
        if (!found.author && R.firstPerson(r.text)) found.author = myName();
        for (const k of ['number', 'author', 'date']) if (!r.own[k]) { r[k] = found[k]; info[k].value = k === 'date' ? R.fmtDate(found[k]) : found[k]; }
        sync();
      });
      return h('div', { class: `nh-rep${many ? '' : ' only'}` },
        many ? h('div', { class: 'nh-rep-head' }, h('strong', {}, `Report ${i + 1}`), h('span', { class: 'spacer' }),
          sum.reports.length > 2 ? h('button', { class: 'icon-btn nh-rep-del', type: 'button', title: `Remove report ${i + 1}`, onclick: async () => {
            if (clean(r.text) && !(await confirmDialog({ title: `Remove Report ${i + 1}?`, message: 'Its text is taken out of this window.', confirmText: 'Remove' }))) return;
            sum.reports.splice(sum.reports.indexOf(r), 1); drawReps(); sync();
          } }, I('x-lg'), h('span', { class: 'sr-only' }, `Remove report ${i + 1}`)) : '') : '',
        text,
        h('div', { class: 'nh-rep-info' }, field('number', 'Report Number', 'Not found'), field('author', 'Written By', 'Not found'), field('date', 'Report Date', 'Not found')));
    }
    const drawReps = () => list.replaceChildren(...(many ? sum.reports : sum.reports.slice(0, 1)).map(repBox),
      many ? h('button', { class: 'btn small nh-rep-add', type: 'button', icon: 'plus-lg', onclick: () => { sum.reports.push(blankReport()); drawReps(); } }, 'Add Another') : '');

    /* ---------- the choices ---------- */
    const lenSel = h('select', { class: 'nh-length', 'aria-label': 'Length', title: 'Short: evidence, money, buys, arrests and legal steps. Standard: everything that matters to the investigation. Detailed: routine steps too.' },
      ...Object.entries(R.LENGTHS).map(([k, l]) => h('option', { value: k, selected: k === sum.length }, l.label)));
    lenSel.addEventListener('change', () => { sum.length = lenSel.value; hint(); });
    const creditBox = h('input', { type: 'checkbox', checked: credit() });
    creditBox.addEventListener('change', () => { sum.credit = creditBox.checked; hint(); });
    if (sum.like == null) sum.like = clean(Vault.data.settings.narrativeLike);
    const likeSel = h('select', { class: 'nh-like', 'aria-label': 'Write like', title: 'An example of yours for the tone. Nothing in it is used as a fact.' }, h('option', { value: '' }, 'CaseVault\'s plain style'));
    CVLibraryUI.templates().then((l) => {
      likeSel.append(...CVLibraryUI.templateOptions(l, sum.like));
      likeSel.value = l.some((x) => x.path === sum.like) ? sum.like : '';
    }).catch(() => {});
    likeSel.addEventListener('change', () => {
      sum.like = likeSel.value; hint();
      Vault.updateSettings({ narrativeLike: sum.like }).catch((err) => toast(err.message, 'error'));
    });
    const goBtn = h('button', { class: 'btn primary nh-go', type: 'button', icon: 'magic', onclick: () => run() }, 'Begin');
    const stopBtn = h('button', { class: 'btn nh-stop', type: 'button', hidden: true, onclick: () => { if (ctrl) ctrl.abort(); } }, 'Stop');
    const status = h('p', { class: 'nh-status small muted', role: 'status' });
    const panels = h('div', { class: 'nh-flags small' });
    const backBtn = h('button', { class: 'btn small nh-back', type: 'button', icon: 'arrow-counterclockwise', title: 'Put the version before this one back on the right', onclick: () => {
      const prev = sum.versions.pop(); if (prev == null) return;
      out.value = prev; sync(); drawPanels(); toast('The version before is back.', 'success', 2500);
    } }, 'Back');
    const keyOf = () => JSON.stringify(using().map((r) => [r.text, r.author]));
    const reports = () => using();
    /** The reports were read already: a change of length, style or choice only writes again. */
    const isRead = () => !!sum.read && sum.key === keyOf();
    const hint = () => { if (isRead() && !ctrl) status.textContent = 'Press Begin to write it again this way. The reports do not have to be read again.'; };

    /** The actions that go in, with your choices. */
    function going() {
      const { items, conflicts } = sum.read;
      return R.chosen(R.settle(items, conflicts, sum.picks, reports()), sum.length, sum.mine);
    }

    async function run() {
      if (ctrl) return;
      const reps = using();
      if (!reps.length) { toast('Paste a report on the left first.', 'error'); return; }
      const Engine = CVChecks.Engine;
      await Engine.refresh().catch(() => {});
      if (!aiReady()) { toast('The local AI engine is not connected. Start Start-CaseVault.bat on the CV-AI drive, then try again.', 'error', 8000); return; }
      const before = out.value;
      ctrl = new AbortController(); const my = ctrl;
      goBtn.disabled = true; stopBtn.hidden = false; out.readOnly = true;
      busy(true);
      const say = (t) => status.replaceChildren(h('span', { class: 'spinner', 'aria-hidden': 'true' }), ` ${t}`);
      say('Starting…');
      const ch = Engine.choice(); const det = Engine.detected;
      const base = { fetchImpl: Engine.fetchImpl(), base: det.base, model: ch.model, signal: my.signal, numCtx: CVAI.numCtxFor(ch.profile) };
      const act = (label, f) => { if (my.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' }); return CVActivity.exclusive('draft', f, { label, model: CVAI.modelName(ch.model) }); };
      const ask = {
        // An answer that is not complete JSON counts as nothing read: those sentences are asked for again, then listed.
        json: (messages, schema) => act('Reading the reports…', () => CVCopilot.chatJSON({ ...base, messages, schema }).catch((err) => { if (err instanceof SyntaxError) return {}; throw err; })),
        text: (messages) => act('Writing the summary…', () => CVCopilot.streamChat({ ...base, messages, onText: () => {} })),
      };
      try {
        if (!isRead()) {
          const key = keyOf();
          const got = await R.readReports(reps, ask, ({ done, total, report }) => say(`Reading ${reps.length > 1 ? `report ${report + 1} of ${reps.length}` : 'the report'}, part ${done} of ${total}…`));
          if (my.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
          sum.read = { ...R.merge(got.perReport), missed: got.missed, dropped: got.dropped };
          sum.key = key; sum.picks = new Map(); sum.mine = new Map();
        }
        const list = going();
        if (!list.length) throw new Error('it found no actions in the text. Try Detailed, or check that the whole report was pasted');
        let style = '';
        if (sum.like) {
          say('Reading your example…');
          style = R.styleSample(((await CVLibraryUI.texts([sum.like], null, { scrub: true }))[0] || {}).text || '');
        }
        const got = await R.writeSummary(list, { reports: reps, credit: credit(), length: sum.length, style }, ask,
          ({ done, total }) => say(`Writing part ${done} of ${total}…`), (t) => { out.value = t; });
        if (my.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
        if (clean(before)) sum.versions.push(before);
        out.value = got.text; sum.put = new Set(); sum.done = true;
        status.textContent = `Done. ${lengthLine(srcText(), got.text)}.${got.plain ? ` ${got.plain} part${got.plain === 1 ? ' is' : 's are'} written plainly from the list, because the AI's wording changed a fact or left one out.` : ''} Check it against the reports before you use it.`;
      } catch (err) {
        out.value = before;
        status.textContent = my.signal.aborted || (err && err.name === 'AbortError') ? 'Stopped: the summary is as it was.' : `The AI could not finish: ${err.message}.`;
      } finally {
        ctrl = null; goBtn.disabled = false; stopBtn.hidden = true; out.readOnly = false;
        busy(false, status.textContent);
        sync(); drawPanels();
      }
    }

    /* ---------- under the summary: what to decide, what to check, what was cut ---------- */
    function drawPanels() {
      const text = out.value;
      if (!clean(text)) { panels.replaceChildren(); return; }
      const bits = [];
      const reps = reports();
      const fresh = isRead();
      if (fresh && sum.done) {
        const { items, conflicts } = sum.read;
        const by = (id) => items.find((x) => x.id === id);
        const open = conflicts.filter((c) => by(c.a) && by(c.b));
        if (open.length) {
          bits.push(h('div', { class: 'nh-panel nh-clash' }, h('h3', {}, I('exclamation-triangle-fill'), ` The reports disagree (${open.length})`),
            h('p', { class: 'muted' }, 'This may be one event told two ways. Choose, then press Begin.'),
            h('ul', {}, ...open.map((c) => {
              const a = by(c.a); const b = by(c.b); const now = sum.picks.get(c.id);
              const pick = (v, label) => h('button', { class: `btn small${now === v ? ' primary' : ''}`, type: 'button', 'aria-pressed': String(now === v), 'data-pick': v, onclick: () => { sum.picks.set(c.id, v); drawPanels(); hint(); } }, label);
              return h('li', { class: 'nh-clash-row' }, h('span', {}, h('div', {}, h('strong', {}, `${R.creditText(a, reps)} (${R.sideOf(a, c.what)}): `), a.action), h('div', {}, h('strong', {}, `${R.creditText(b, reps)} (${R.sideOf(b, c.what)}): `), b.action),
                h('div', { class: 'nh-clash-pick' }, pick('a', `Use ${R.sideOf(a, c.what)}`), pick('b', `Use ${R.sideOf(b, c.what)}`), pick('both', 'Two Events: Keep Both'))));
            }))));
        }
      }
      const confirms = [...text.matchAll(/\[CONFIRM:\s*([^\]\n]*)\]/g)].map((m) => m[1].trim());
      const noWho = R.noActor(text); const self = R.selfIn(text);
      if (confirms.length) bits.push(h('p', { class: 'nh-confirm' }, I('exclamation-triangle-fill'), h('span', {}, `To fill in (${confirms.length}): `), ...[...new Set(confirms)].flatMap((x, i) => [i ? ', ' : '', h('mark', {}, x)]),
        confirms.includes('who') ? h('span', { class: 'muted' }, '. "Who" means the report does not say who did it.') : ''));
      if (noWho.length) bits.push(h('p', { class: 'nh-nowho' }, I('exclamation-triangle-fill'), h('span', {}, `Nobody named as doing it (${noWho.length}): `), ...noWho.flatMap((x, i) => [i ? ' ' : '', h('mark', {}, x)])));
      if (self.length) bits.push(h('p', { class: 'nh-self' }, I('exclamation-triangle-fill'), h('span', {}, `Not in the third person (${self.length}): `), ...self.flatMap((x, i) => [i ? ' ' : '', h('mark', {}, x)])));
      if (!confirms.length && !noWho.length && !self.length) bits.push(h('p', { class: 'nh-ok ok-text' }, '✓ Third person, and every action has somebody or something named.'));
      if (fresh && sum.done) {
        const inNow = new Set(going().map((x) => x.id));
        const settled = new Set(R.settle(sum.read.items, sum.read.conflicts, sum.picks, reps).map((x) => x.id));
        const cut = sum.read.items.filter((x) => !inNow.has(x.id) && settled.has(x.id) && !sum.put.has(`a${x.id}`));
        const missed = sum.read.missed.filter((m) => !sum.put.has(`m${m.report}-${m.i}`));
        const back = (key, sentence, date, id) => h('button', { class: 'btn small nh-putback', type: 'button', onclick: () => {
          sum.versions.push(out.value);
          out.value = R.putIn(out.value, sentence, date);
          sum.put.add(key); if (id) sum.mine.set(id, true);
          sync(); drawPanels();
          toast('Put in at its date. Read it in place.', 'success', 3000);
        } }, 'Put Back');
        const rows = [
          ...missed.filter((m) => m.facts).map((m) => h('li', { class: 'nh-missed' }, h('span', {}, h('strong', {}, 'The AI did not use this: '), m.text, h('span', { class: 'muted' }, ` (${R.creditOf(reps[m.report], m.report)})`)), back(`m${m.report}-${m.i}`, `${R.creditOf(reps[m.report], m.report)} states: "${m.text.replace(/["“”]/g, "'")}"`, dateOfMissed(m)))),
          ...cut.map((x) => h('li', {}, h('span', {}, x.date ? h('span', { class: 'muted' }, `${R.fmtDate(x.date)}: `) : '', x.action, h('span', { class: 'muted' }, ` (${R.creditText(x, reps)})`)), back(`a${x.id}`, R.plainSentence(x, { reports: reps, credit: credit(), date: true }), x.date, x.id))),
          ...missed.filter((m) => !m.facts).map((m) => h('li', {}, h('span', {}, m.text, h('span', { class: 'muted' }, ` (${R.creditOf(reps[m.report], m.report)})`)), back(`m${m.report}-${m.i}`, `${R.creditOf(reps[m.report], m.report)} states: "${m.text.replace(/["“”]/g, "'")}"`, dateOfMissed(m)))),
        ];
        const urgent = missed.filter((m) => m.facts).length;
        bits.push(rows.length ? h('details', { class: 'nh-panel nh-cut', open: cutOpen || urgent > 0, ontoggle: (e) => { cutOpen = e.target.open; } }, h('summary', {}, `What was cut (${rows.length})${urgent ? `, ${urgent} with facts in ${urgent === 1 ? 'it' : 'them'}` : ''}`), h('ul', {}, ...rows)) : h('p', { class: 'muted' }, 'Nothing was cut.'));
      } else if (sum.read) bits.push(h('p', { class: 'muted' }, 'The reports on the left changed since this summary: press Begin to read them again.'));
      panels.replaceChildren(...bits);
    }
    let cutOpen = false;
    /** The date a sentence nothing was made of belongs to: its own, or the action before it. */
    function dateOfMissed(m) {
      const before = sum.read.items.filter((x) => x.report === m.report && x.date && x.at[0] < m.i).sort((a, b) => b.at[0] - a.at[0])[0];
      return R.isoDate(m.text) || (before ? before.date : '');
    }

    const copy = async () => {
      if (!clean(out.value)) return toast('There is no summary to copy yet.', 'info');
      try { await navigator.clipboard.writeText(out.value); toast('The summary is copied.', 'success'); } catch { out.select(); toast('Press Ctrl+C to copy the selected text.', 'info'); }
      return undefined;
    };
    const clear = async () => {
      if (!clean(srcText()) && !clean(out.value)) return;
      if (!(await confirmDialog({ title: 'Start Over?', message: 'This empties the reports and the summary. Anything not saved to a case or copied is gone.', confirmText: 'Start Over', danger: true }))) return;
      if (ctrl) ctrl.abort();
      Object.assign(state, { sum: Object.assign(newSum(), { length: sum.length, credit: sum.credit, like: sum.like }) });
      render(main);
    };
    out.addEventListener('input', () => { sync(); drawPanels(); });

    main.replaceChildren(h('div', { class: 'nh-page nh-summary' }, tabs(main, () => !!ctrl),
      h('p', { class: 'muted small nh-intro' }, many ? 'Paste each report in its own box and click Begin. You get one summary of all of them, in time order and in the third person, with somebody named for every action.' : 'Paste the report and click Begin. You get a shorter version in time order and in the third person, with somebody named for every action.', ' Nothing is kept on this PC: save it to a case or copy it before you close CaseVault.'),
      h('section', { class: 'nh-promptbar cv-boxed' }, h('div', { class: 'nh-options nh-sum-opts' },
        h('label', { class: 'field' }, h('span', {}, 'Length'), lenSel),
        h('label', { class: 'field' }, h('span', {}, 'Write Like'), likeSel),
        h('label', { class: 'check nh-credit', title: 'Puts the report each sentence comes from in parentheses at its end.' }, creditBox, ' Name the source report'),
        h('div', { class: 'nh-go-row' }, stopBtn, goBtn))),
      status,
      h('div', { class: 'nh-cols' },
        h('section', { class: 'nh-col nh-left' },
          h('div', { class: 'nh-col-head' }, h('h2', {}, many ? 'Reports' : 'Report'), count, h('span', { class: 'spacer' }), h('button', { class: 'btn small nh-clear', type: 'button', icon: 'x-lg', onclick: clear }, 'Start Over')),
          list),
        h('section', { class: 'nh-col nh-right' },
          h('div', { class: 'nh-col-head' }, h('h2', {}, 'Summary'), outCount, h('span', { class: 'spacer' }), backBtn),
          out,
          h('div', { class: 'nh-out-actions' }, h('button', { class: 'btn nh-copy', type: 'button', icon: 'clipboard2-check', onclick: copy }, 'Copy'), h('span', { class: 'spacer' }),
            h('button', { class: 'btn primary nh-save', type: 'button', icon: 'folder-plus', onclick: () => saveToCase(out.value, () => {}, { title: many ? 'Combined Summary' : 'Report Summary', type: 'summary', fresh: true }) }, 'Save to a Case')),
          panels))));
    drawReps(); sync(); drawPanels();
  }


  /* ---------- v1.197: its own window, floating over CaseVault ----------
   * Moved by its title bar, resized from the corner, made bigger or minimized to a small bar. It
   * stays open (and the AI keeps writing) while you work on other pages; the bar shows when it is
   * done. Close hides it: the text stays in memory until CaseVault is closed. */
  let win = null;
  const pos = { at: null, size: 'normal' };
  let busyNow = false;
  function busy(on, line = '') {
    busyNow = on;
    if (!win) return;
    win.box.classList.toggle('nh-busy', on);
    win.note.textContent = on ? 'Writing…' : (line && /^Done/.test(line) ? 'Done' : '');
    win.note.hidden = !win.note.textContent;
  }
  function placeWin() {
    const { box } = win;
    if (pos.at && pos.size !== 'big') {
      box.style.left = `${Math.round(Math.max(4, Math.min(pos.at.x, innerWidth - 160)))}px`;
      box.style.top = `${Math.round(Math.max(4, Math.min(pos.at.y, innerHeight - 40)))}px`;
      box.style.right = 'auto'; box.style.bottom = 'auto';
    } else { box.style.left = ''; box.style.top = ''; box.style.right = ''; box.style.bottom = ''; }
    box.classList.toggle('placed', !!pos.at); // moved: no longer centered
  }
  function sizeWin(size) {
    pos.size = size;
    win.box.classList.toggle('big', size === 'big');
    win.box.classList.toggle('min', size === 'min');
    const { h } = ui;
    win.sizeBtn.replaceChildren(ui.icon(size === 'big' ? 'arrows-angle-contract' : 'arrows-angle-expand'), h('span', { class: 'sr-only' }, size === 'big' ? 'Smaller' : 'Bigger'));
    win.sizeBtn.title = size === 'big' ? 'Smaller' : 'Bigger: fill the screen';
    win.minBtn.title = size === 'min' ? 'Show the Narrative Helper again' : 'Minimize: keep it working, out of the way';
    placeWin();
  }
  function buildWin() {
    const { h } = ui;
    const iconBtn = (name, label, onclick, cls = '') => h('button', { class: `icon-btn ${cls}`, type: 'button', title: label, onclick }, ui.icon(name), h('span', { class: 'sr-only' }, label));
    const note = h('span', { class: 'nh-win-note small', hidden: true, 'aria-live': 'polite' });
    const sizeBtn = iconBtn('arrows-angle-expand', 'Bigger: fill the screen', () => sizeWin(pos.size === 'big' ? 'normal' : 'big'), 'nh-win-size');
    const minBtn = iconBtn('dash-lg', 'Minimize: keep it working, out of the way', () => sizeWin(pos.size === 'min' ? 'normal' : 'min'), 'nh-win-min');
    const closeBtn = iconBtn('x-lg', 'Close. Your text is kept until CaseVault is closed.', () => closeWin(), 'nh-win-close');
    const head = h('div', { class: 'chat-float-head nh-win-head', title: 'Drag to move' },
      h('div', { class: 'chat-float-title' }, ui.icon('journal-text'), h('strong', {}, 'Narrative Helper')), note, h('div', { class: 'spacer' }), sizeBtn, minBtn, closeBtn);
    const body = h('div', { class: 'chat-float-body nh-win-body' });
    const box = h('section', { class: 'chat-float nh-float', id: 'nh-float', role: 'dialog', 'aria-label': 'Narrative Helper', hidden: true }, head, body);
    document.body.append(box);
    head.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button') || pos.size === 'big') return;
      const r = box.getBoundingClientRect();
      const dx = e.clientX - r.left; const dy = e.clientY - r.top;
      head.setPointerCapture(e.pointerId);
      box.classList.add('moving');
      const move = (ev) => { pos.at = { x: ev.clientX - dx, y: ev.clientY - dy }; placeWin(); };
      const up = () => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); box.classList.remove('moving'); };
      head.addEventListener('pointermove', move);
      head.addEventListener('pointerup', up);
    });
    // a click on a minimized bar opens it again
    head.addEventListener('click', (e) => { if (pos.size === 'min' && !e.target.closest('button')) sizeWin('normal'); });
    // the window you touch comes to the front of the other floating boxes
    box.addEventListener('pointerdown', () => { document.querySelectorAll('.chat-float').forEach((x) => x.classList.toggle('float-front', x === box)); }, true);
    win = { box, body, head, note, sizeBtn, minBtn };
    busy(busyNow);
  }
  /** Open the window (drawn once; later opens show it as it was, still working if it was). */
  async function openWin() {
    if (!win) buildWin();
    const first = !win.body.firstChild;
    win.box.hidden = false;
    document.body.classList.add('nh-open');
    if (pos.size === 'min') sizeWin('normal');
    if (first) await render(win.body);
    const p = win.body.querySelector('.nh-src, .nh-rep-text');
    if (p && first) p.focus();
  }
  function closeWin() {
    if (!win) return;
    win.box.hidden = true;
    document.body.classList.remove('nh-open');
  }
  /** The vault was closed or the SSD pulled: the window goes, with the text in it. */
  function reset() {
    Object.assign(state, { caseId: '', src: '', out: '', versions: [], opened: null, sum: newSum() });
    if (win) { win.box.remove(); win = null; }
    document.body.classList.remove('nh-open');
  }

  /** v1.201: a file was renamed: the example chosen under Write Like, and its name in the list. */
  function renamed(from, to) {
    if (state.sum.like === from) state.sum.like = to;
    const sel = win && win.body.querySelector('.nh-like');
    for (const o of sel ? sel.options : []) if (o.value === from) { o.value = to; o.textContent = to.split('/').pop().replace(/\.[^.]+$/, ''); }
  }

  function init(kit) { ui = kit; }
  root.CVNarrativeHelper = { init, render, open: openWin, close: closeWin, reset, renamed, isOpen: () => !!(win && !win.box.hidden), words, lengthLine, _state: state };
})(this);
