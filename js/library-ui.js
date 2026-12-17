/* CaseVault — Templates (with the Library since v1.198) and AI writing behavior in Settings, the text
 * of a template for a new report, and the examples for Draft with AI. See js/library.js.
 */
'use strict';

(function (root) {
  let ui = null;
  const L = () => root.CVLibrary;
  const textMemo = new Map();

  /* v1.199: the go-bys: Word and PDF files in Other Files (USPIS, DEA, INET, Training, Other and your
   * own folders), read where they are, never copied. Their path here is "@other/<folder>/<file>". */
  const GOBY = '@other/';
  const isGoBy = (path) => String(path || '').startsWith(GOBY);
  const goByParts = (path) => { const p = path.slice(GOBY.length); const at = p.indexOf('/'); return { folder: p.slice(0, at), base: p.slice(at + 1) }; };
  const readFileOf = (path) => { if (!isGoBy(path)) return Vault.readLibraryFile(path); const { folder, base } = goByParts(path); return Vault.readShared('other', folder, base); };
  const WORD_PDF = /\.(docx|pdf)$/i;
  const sigOf = (f) => `${f.size}|${f.modified}`;
  const goByOff = () => ((Vault.data && Vault.data.settings.goByOff) || []);
  const goByFolders = async () => [...Vault.OTHER_FOLDERS.map((f) => ({ name: f.name, label: f.label || f.name })), ...(await Vault.otherCustomFolders()).map((n) => ({ name: n, label: n }))];

  /** The go-bys: [{ path, name, folder, folderLabel, size, modified, source: 'other', category, docType,
   * ready (its text was read), empty (no text in it) }]. { all }: also in folders turned off. */
  async function goBys({ all = false } = {}) {
    const meta = await Vault.readLibraryMeta();
    const off = goByOff();
    const out = [];
    for (const f of await goByFolders()) {
      if (!all && off.includes(f.name)) continue;
      const files = (await Vault.listShared('other', f.name)).filter((x) => WORD_PDF.test(x.base) && !x.base.startsWith('~$'));
      // A certificate with its details filled in is a record of yours, not something to write like.
      const certs = f.name === 'Training' && files.length ? await Vault.readTraining().catch(() => ({})) : {};
      for (const x of files) {
        const d = certs[x.base];
        if (d && ['course', 'provider', 'date', 'hours', 'expires'].some((k) => d[k])) continue;
        const path = `${GOBY}${f.name}/${x.base}`;
        const m = meta.items[path] || {};
        const ready = m.sig === sigOf(x);
        const byName = L().guessDocType(x.base);
        const cat = L().guessCategory(x.base) || m.kind || null; // v1.201: kept when a file is renamed
        out.push({ path, name: x.base, folder: f.name, folderLabel: f.label, size: x.size, modified: x.modified, source: 'other', always: false,
          category: cat && cat !== 'directives' ? cat : 'other', docType: m.docType || (byName !== 'any' ? byName : (ready && m.readType) || 'any'), ready, empty: ready && !!m.empty });
      }
    }
    return out;
  }

  /** Reads the go-bys that were not read yet, one after another in the background, and keeps their text
   * on the SSD, so a scan is read with OCR only once. onStep() after each one. */
  let reading = null;
  const readFailed = new Set();
  const stepListeners = new Set();
  function readGoBys() {
    if (reading) return reading;
    const at = Vault.root;
    reading = (async () => {
      for (;;) {
        const list = (await goBys()).filter((i) => !i.ready && !readFailed.has(`${i.path}|${sigOf(i)}`));
        if (!list.length) return;
        for (const it of list) {
          if (Vault.root !== at || !Vault.data) return;
          try {
            const text = it.size > 80 * 1024 * 1024 ? '' : await textOf(it.path);
            if (Vault.root !== at) return;
            if (!(await readFileOf(it.path))) continue; // deleted or renamed meanwhile
            await setMeta(it.path, { sig: sigOf(it), readType: L().guessFromText(text), empty: text.trim().length < 40 }, { quiet: true });
          } catch (err) {
            if (FS.isDisconnectError(err) && err.name !== 'NotFoundError') return;
            readFailed.add(`${it.path}|${sigOf(it)}`);
            console.warn('Could not read a go-by', err);
          }
          for (const fn of stepListeners) fn();
          await new Promise((r) => setTimeout(r, 30));
        }
      }
    })().catch((err) => console.warn('Reading the go-bys stopped', err)).finally(() => { reading = null; });
    return reading;
  }

  /* v1.199: templates are Word or PDF files. The .md and .txt ones from before become Word files: made,
   * read back and compared word for word, and only then is the old file removed. One that doesn't come
   * back the same stays as it is. */
  const keptAsText = new Set();
  let converting = null;
  const wordsOf = (t) => String(t).split('\n').map((l) => l.replace(/^\s*(#{1,6}|[-*+>])\s+/, '')).join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  async function docxText(buf) {
    const xml = await CVExtract.unzipEntry(buf, 'word/document.xml');
    if (!xml) throw new Error('it has no document body');
    const numbering = await CVExtract.unzipEntry(buf, 'word/numbering.xml').catch(() => null);
    return CVDocxView.toTemplate(CVDocxView.parse(xml, numbering || ''));
  }
  function textToWord() {
    if (converting) return converting;
    converting = (async () => {
      const list = (await Vault.listLibrary()).filter((f) => /\.(md|txt)$/i.test(f.name) && !keptAsText.has(f.path));
      if (!list.length) return;
      const meta = await Vault.readLibraryMeta();
      for (const f of list) {
        try {
          const raw = await (await Vault.readLibraryFile(f.path)).text();
          const text = /\.txt$/i.test(f.name) ? raw.split(/\r?\n/).join('\n\n') : raw;
          const title = f.name.replace(/\.(md|txt)$/i, '');
          const bytes = CVDocx.buildDocx(text, { title });
          const back = await docxText(await new Blob([bytes]).arrayBuffer());
          if (!raw.trim() || wordsOf(back) !== wordsOf(text)) { keptAsText.add(f.path); continue; }
          const m = meta.items[f.path] || {};
          const path = await Vault.saveLibraryFile(f.folder, `${title}.docx`, new File([bytes], `${title}.docx`));
          const saved = await Vault.readLibraryFile(path);
          if (!saved || wordsOf(await docxText(await saved.arrayBuffer())) !== wordsOf(text)) throw new Error('the Word file did not save correctly');
          // form: it was written as a form with {{placeholders}}, so there is no old case in it to blank out.
          await setMeta(path, { docType: m.docType || L().guessDocType(f.name), always: !!m.always, ...(/\{\{[^{}]+\}\}/.test(raw) ? { form: true } : {}) }, { quiet: true });
          await Vault.deleteLibraryFile(f.path);
        } catch (err) {
          if (FS.isDisconnectError(err) && err.name !== 'NotFoundError') throw err;
          keptAsText.add(f.path); console.warn(`Kept ${f.name} as it was`, err);
        }
      }
    })().finally(() => { converting = null; });
    return converting;
  }

  /** The files in Settings → Templates with their settings: [{ path, folder, name, size, modified, category, docType, always }]. */
  async function libraryItems() {
    // v1.198: templates kept the old way (templates\\*.md) join the folders here.
    await Vault.adoptTemplates((name) => L().category(L().guessCategory(name) || 'other').folder)
      .catch((err) => { if (FS.isDisconnectError(err) && err.name !== 'NotFoundError') throw err; console.warn('Could not move the old templates', err); });
    await textToWord();
    const [files, meta] = await Promise.all([Vault.listLibrary(), Vault.readLibraryMeta()]);
    return files.map((f) => {
      const cat = L().categoryOfFolder(f.folder);
      const m = meta.items[f.path] || {};
      return { ...f, category: cat ? cat.key : 'other', docType: (cat && cat.type) || m.docType || L().guessDocType(f.name), always: !!m.always };
    });
  }
  /** Everything the AI can learn from and a report can start from: the templates and the go-bys. */
  async function items() {
    const mine = await libraryItems();
    return [...mine, ...(await goBys())];
  }

  // One change at a time: the go-bys are read in the background while you work.
  let metaChain = Promise.resolve();
  function setMeta(path, patch, { quiet = false } = {}) {
    const go = async () => {
      const meta = await Vault.readLibraryMeta();
      meta.items[path] = { ...(meta.items[path] || {}), ...patch };
      await (quiet ? Vault.writeLibraryMeta(meta) : ui.Save.track('library', () => Vault.writeLibraryMeta(meta)));
    };
    const p = metaChain.then(go);
    metaChain = p.catch(() => {});
    return p;
  }

  /* ---------- v1.149: real names in examples ---------- */
  /** What CaseVault knows to look for: every case's numbers, clients and subjects, this case's
   * people, you, and the watch list (Settings). Plus the usual patterns (phones, addresses, SSNs…). */
  function knownFor(caseObj = null) {
    const s = (Vault.data && Vault.data.settings) || {};
    const cases = (Vault.data && Vault.data.cases) || [];
    const subjects = cases.map((c) => String(c.subject || '').trim()).filter((v) => v.length >= 3).map((value) => ({ value, type: 'known' }));
    return [...root.CVPii.knownTerms({ caseObj, affiant: s.affiant, watchlist: s.piiWatchlist || [], caseIndex: cases }), ...subjects];
  }
  /** v1.198: in two passes. A name is often recognized only once ("Suspect John Doe"), so each one found
   * is then looked for everywhere, also as "Doe, John" and "Doe" alone. */
  const plainName = (v) => {
    const [a, b] = v.replace(/\s+/g, ' ').split(',').map((x) => x.trim());
    return !b || a.includes(' ') ? a : `${b.split(' ')[0]} ${a}`; // "Pat Roe, Star" -> "Pat Roe"; "DOE, John M" -> "John DOE"
  };
  // scan() looks for a surname alone from four letters up; here from three (Doe, Roe, Lee), but not
  // the ones that are everyday words.
  const shortSurname = (v) => { const last = v.split(' ').pop(); return /^[a-z]{3}$/i.test(last) && !/^(may|day|way|man|men|law|key|car|gun|sun|son|new|old|two|one|low|bow|red|fox|the|and|for|was|had|his|her)$/i.test(last) ? [{ value: last, type: 'person' }] : []; };
  const namesIn = (text, known) => [...new Set(root.CVPii.scan(text, { known }).filter((f) => f.type === 'person').map((f) => plainName(f.value)))]
    .flatMap((value) => [{ value, type: 'person' }, ...shortSurname(value)]);
  const termsFor = (text, caseObj = null) => {
    const known = knownFor(caseObj);
    const short = known.filter((k) => k.type === 'known' && /^[A-Za-z'-]+(?: [A-Za-z.'-]+){1,3}$/.test(k.value)).flatMap((k) => shortSurname(k.value));
    return [...known, ...short, ...namesIn(String(text || ''), known)];
  };
  const scrubScan = (text, caseObj = null) => root.CVPii.scan(text, { known: termsFor(text, caseObj) });
  /** The findings as a short list: "Name: DOE, John", at most 12, then "and N more". */
  function findingsList(findings) {
    const { h } = ui;
    const seen = new Set(); const rows = [];
    for (const f of findings) { const k = `${f.label}|${f.value.toLowerCase()}`; if (seen.has(k)) continue; seen.add(k); rows.push(f); }
    return h('ul', { class: 'scrub-list' }, ...rows.slice(0, 12).map((f) => h('li', {}, h('span', { class: 'scrub-type' }, f.label), ' ', h('span', { class: 'scrub-value' }, f.value))),
      rows.length > 12 ? h('li', { class: 'muted' }, `and ${rows.length - 12} more`) : null);
  }

  /** The folders a file can go in, as <option>s (an old folder only for a file still in it). */
  const folderOptions = (selected, role = null) => L().CATEGORIES.filter((c) => c.key === selected || (!c.legacy && (!role || c.role === role)))
    .map((c) => ui.h('option', { value: c.key, selected: c.key === selected }, c.label));

  /** Text (a report) saved as a Word file in one of the folders. -> its path. */
  async function saveAsWord(key, name, text, docType) {
    const file = `${FS.safeName(String(name || 'Template').replace(/\.(docx|md|txt)$/i, ''))}.docx`;
    const path = await ui.Save.track('library', () => Vault.saveLibraryFile(L().category(key).folder, file, new File([CVDocx.buildDocx(text, { title: name })], file)));
    await setMeta(path, { docType: docType || L().docTypeFor(key, name), always: false });
    return path;
  }

  /** Save as Template (a report's Export menu): the report as a Word file, with names, numbers and
   * addresses swapped for placeholders ([NAME_1]…). v1.198: this was two buttons, Save Template and
   * Use as AI Example; a template is both now. */
  async function addFromReport(caseObj, title, text, type) {
    const { h } = ui;
    const findings = scrubScan(text, caseObj);
    const { text: clean, replaced } = root.CVPii.redact(text, findings);
    const docType = L().DOC_TYPES.some(([k]) => k === type) ? type : L().guessDocType(`${title} ${type}`);
    const byType = { subpoena: 'subpoena', summary: 'summary' }[type];
    const guess = L().guessCategory(type === 'affidavit' ? `${title} warrant` : title) || byType || (['affidavit', 'other'].includes(type) ? 'other' : 'examples');
    const kindSel = h('select', { 'aria-label': 'Kind' }, folderOptions(guess, 'example'));
    const nameIn = h('input', { type: 'text', maxlength: 80, value: title || 'Report', 'aria-label': 'Name' });
    const pre = h('textarea', { class: 'scrub-preview', rows: 10, readonly: true }); pre.value = clean;
    const ok = await ui.openDialog((close) => h('form', { class: 'scrub-form', onsubmit: (e) => { e.preventDefault(); close(true); } },
      h('h2', { icon: 'bookmark-plus' }, 'Save as Template'),
      h('p', { class: 'muted small' }, replaced ? `${replaced} name${replaced === 1 ? '' : 's'}, number${replaced === 1 ? '' : 's'} or address${replaced === 1 ? '' : 'es'} were swapped for placeholders like [NAME_1]. Read it before saving: unusual names can slip through.` : 'Nothing that looks like a name, number or address was found. Read it before saving: unusual names can slip through.'),
      replaced ? findingsList(findings) : null,
      ui.field('Name', nameIn), ui.field('Kind', kindSel), pre,
      CVKit.cancelRow(h, () => close(false), h('button', { class: 'btn primary', type: 'submit', icon: 'bookmark-plus' }, 'Save Template'))));
    if (!ok) return false;
    try {
      await saveAsWord(kindSel.value, nameIn.value.trim() || title, pre.value, docType);
      ui.toast(`Saved in Settings → Templates → ${L().category(kindSel.value).label}.`, 'success', 4000);
      return true;
    } catch { return false; }
  }

  /* ---------- v1.198: a finished document as the start of a new one ---------- */

  const TAG_WORDS = { NAME: 'name', CASENO: 'case number', PHONE: 'phone', EMAIL: 'email', ADDRESS: 'address', PLATE: 'plate', VIN: 'VIN', IP: 'IP address', SSN: 'SSN', CARD: 'card number', ACCOUNT: 'account number', DOB: 'date of birth', ID: 'ID number', PASSPORT: 'passport number' };
  /**
   * The old case's names, numbers and addresses become [CONFIRM: name 1], [CONFIRM: address 2]…
   * (the same one each time), so none is carried into the new document by mistake. Your own details
   * (My Profile), {{placeholders}} and [CONFIRM: …] stay. -> { text, replaced }
   */
  function blankOut(text) {
    const me = Object.values((Vault.data && Vault.data.settings.affiant) || {}).map((v) => String(v || '').trim().toLowerCase()).filter((v) => v.length >= 3);
    const mine = (f) => me.some((v) => ` ${v.replace(/[.,]/g, '')} `.includes(` ${f.value.trim().toLowerCase().replace(/[.,]/g, '')} `));
    const map = {};
    let replaced = 0;
    const known = termsFor(text);
    const out = String(text || '').split(/(\{\{[^{}]*\}\}|\[CONFIRM:[^\]]*\])/).map((part, i) => {
      if (i % 2) return part;
      const r = root.CVPii.redact(part, root.CVPii.scan(part, { known }).filter((f) => !mine(f)), { map });
      replaced += r.replaced;
      return r.text;
    }).join('');
    return { text: out.replace(/\[([A-Z]+)_(\d+)\]/g, (all, tag, n) => (TAG_WORDS[tag] ? `[CONFIRM: ${TAG_WORDS[tag]} ${n}]` : all)), replaced };
  }

  /** A file's text with its headings, bold, lists and tables (Word), or as it reads (PDF). */
  async function formattedText(path) {
    const file = await readFileOf(path);
    if (!file) throw new Error('that template is not there any more');
    return /\.docx$/i.test(file.name) ? docxText(await file.arrayBuffer()) : textOf(path);
  }

  /** The text a new report starts with: the template with the old case's details marked to fill, and
   * any {{placeholders}} in it filled from this case. -> { text, replaced } */
  async function templateText(path, caseObj) {
    const raw = await formattedText(path);
    if (!raw.trim()) throw new Error('no text was found in it. If it is a scan, save it from Word or a searchable PDF');
    // A form with {{placeholders}} made in CaseVault before v1.198 has no case in it.
    const form = (/\.md$/i.test(path) || !!((await Vault.readLibraryMeta()).items[path] || {}).form) && /\{\{[^{}]+\}\}/.test(raw);
    const { text, replaced } = form ? { text: raw, replaced: 0 } : blankOut(raw);
    return { replaced, text: CVDraft.fillTemplate(text, CVDraft.templateContext(caseObj, new Date(), Vault.data.settings.affiant, await CVClosingUI.templateExtra(caseObj))) };
  }

  const hasPlaceholders = async (path) => /\{\{\s*arrest\./i.test(await formattedText(path).catch(() => ''));

  /** What can start a report: everything but the directives. */
  const READABLE = /\.(docx|pdf|md|txt)$/i; // .md and .txt: only one that could not become Word
  async function templates() {
    return (await items()).filter((i) => i.category !== 'directives' && READABLE.test(i.name));
  }
  /* v1.201: Rename, for a template or a file of Other Files. What CaseVault knows about the file goes
   * with it: its text (a scan is not read again), its type and kind, and the Write Like choice. */
  async function renameFile(path, stem) {
    const file = await readFileOf(path);
    if (!file) throw new Error('that file is not there any more');
    const text = await Vault.readLibraryText(path, file.size, file.lastModified).catch(() => null);
    const was = isGoBy(path) ? (await goBys({ all: true })).find((i) => i.path === path) : null;
    let to;
    if (isGoBy(path)) { const { folder, base } = goByParts(path); to = `${GOBY}${folder}/${await Vault.renameShared('other', folder, base, stem)}`; } else to = await Vault.renameLibraryFile(path, stem);
    if (to === path) return to;
    const now = await readFileOf(to);
    if (text != null) await Vault.writeLibraryText(to, now.size, now.lastModified, text).catch(() => {});
    const go = async () => {
      const meta = await Vault.readLibraryMeta();
      const m = { ...(meta.items[path] || {}) };
      delete meta.items[path];
      if (m.sig) m.sig = `${now.size}|${now.lastModified}`;
      if (was) {
        if (!m.docType && was.docType !== 'any') m.docType = was.docType;
        if (was.category !== 'other') m.kind = was.category;
      } else if (!isGoBy(path) && !m.docType) m.docType = L().docTypeFor((L().categoryOfFolder(path.split('/').slice(0, -1).join('/')) || {}).key, file.name);
      if (Object.keys(m).length) meta.items[to] = m;
      await Vault.writeLibraryMeta(meta);
    };
    const p = metaChain.then(go); metaChain = p.catch(() => {}); await p;
    if (Vault.data.settings.narrativeLike === path) await Vault.updateSettings({ narrativeLike: to });
    if (root.CVNarrativeHelper) CVNarrativeHelper.renamed(path, to);
    return to;
  }
  /** Asks for the new name. -> the new path, or null. */
  async function renameDialog(path, name) {
    const { h, toast } = ui;
    const ext = (/\.[^.]+$/.exec(name) || [''])[0];
    const inp = h('input', { type: 'text', maxlength: 120, value: name.slice(0, name.length - ext.length), 'aria-label': 'File name', autocomplete: 'off' });
    setTimeout(() => { inp.focus(); inp.select(); }, 60);
    const stem = await ui.openDialog((close) => h('form', { class: 'dialog-form lib-rename', onsubmit: (e) => { e.preventDefault(); if (inp.value.trim()) close(inp.value.trim()); } },
      h('h2', { icon: 'pencil-square' }, 'Rename File'),
      ui.field('File Name', inp),
      h('p', { class: 'muted small' }, `It stays a ${ext ? ext.slice(1).toUpperCase() : ''} file, and the document itself is not changed. Put the kind in the name, for example "Snapchat Warrant 1".`),
      CVKit.cancelRow(h, () => close(null), h('button', { class: 'btn primary', type: 'submit', icon: 'pencil-square' }, 'Rename'))));
    if (!stem) return null;
    try {
      const to = await ui.Save.track('library', () => renameFile(path, stem));
      toast(`Renamed to ${to.split('/').pop()}.`, 'success', 3000);
      return to;
    } catch (err) {
      if (FS.isDisconnectError(err) && err.name !== 'NotFoundError') return null;
      toast(`Not renamed: ${err.message}`, 'error', 8000);
      return null;
    }
  }

  const titleOf = (name) => String(name).replace(/\.[^.]+$/, '');
  /** The templates as <optgroup>s by kind, for a <select>. */
  const templateOptions = (list, selected = '') => [
    ...L().CATEGORIES.map((c) => [c, list.filter((i) => i.source !== 'other' && i.category === c.key)]),
    ...[...new Set(list.filter((i) => i.source === 'other').map((i) => i.folderLabel))].map((label) => [{ label: `Other Files → ${label}` }, list.filter((i) => i.source === 'other' && i.folderLabel === label && !i.empty)]),
  ].filter(([, l]) => l.length)
    .map(([c, l]) => ui.h('optgroup', { label: c.label }, l.map((i) => ui.h('option', { value: i.path, selected: i.path === selected }, titleOf(i.name)))));

  /** A new report in a case from a template. -> its slug */
  async function startReport(caseId, item, { title = '', type = '' } = {}) {
    const caseObj = await Vault.getCase(caseId);
    const { text, replaced } = await templateText(item.path, caseObj);
    const name = title || titleOf(item.name);
    const slug = await Vault.newDraftSlug(caseId, name);
    await ui.Save.track(`draft:${caseId}:${slug}`, () => Vault.saveDraft(caseId, slug, { title: name, type: type || L().reportTypeOf(item.docType), ai: false, created: new Date().toISOString(), template: item.path }, text));
    if (replaced) ui.toast(`${replaced} name${replaced === 1 ? '' : 's'}, number${replaced === 1 ? '' : 's'} and address${replaced === 1 ? '' : 'es'} from the old case are marked [CONFIRM: …]. An unusual name can slip through, and dates, amounts and facts are still the old case's: go through all of it.`, 'info', 15000);
    return slug;
  }

  /** The file's text, read once and kept in library/.cache on the SSD. */
  async function textOf(path) {
    const file = await readFileOf(path);
    if (!file) return '';
    const key = `${path}|${file.size}|${file.lastModified}`;
    if (textMemo.has(key)) return textMemo.get(key);
    let text = await Vault.readLibraryText(path, file.size, file.lastModified).catch(() => null);
    if (text == null) {
      if (/\.(md|txt)$/i.test(file.name)) text = await file.text();
      else {
        const out = await CVExtract.extract(file, file.name, undefined, isGoBy(path) ? { maxOcr: 30 } : {});
        text = (out.paragraphs || []).map((p) => p.text).join('\n\n');
      }
      await Vault.writeLibraryText(path, file.size, file.lastModified, text).catch(() => {});
    }
    textMemo.set(key, text);
    return text;
  }

  /** [{ title, text }] for the chosen paths, for draftMessages(). v1.183: scrub: names, numbers and
   * addresses swapped for placeholders before the AI sees them (examples kept "as they are" too). */
  async function texts(paths, onProgress, { scrub = false } = {}) {
    const out = [];
    for (const p of paths) {
      if (onProgress) onProgress(p.split('/').pop());
      try {
        let t = await textOf(p);
        if (scrub && t.trim() && root.CVPii) t = root.CVPii.redact(t, scrubScan(t)).text;
        // v1.201: an example's file name often has the subject's name in it: the AI gets a number instead.
        if (t.trim()) out.push({ title: scrub ? `Example ${out.length + 1}` : p.split('/').pop().replace(/\.[^.]+$/, ''), text: t });
      } catch (err) {
        if (FS.isDisconnectError(err)) throw err;
        ui.toast(`Skipped ${p.split('/').pop()}: ${err.message}`, 'error', 6000);
      }
    }
    return out;
  }

  /**
   * v1.183: the Library for Ask AI and Ask AI to Edit: the directives marked "always" (shortened),
   * and the few example passages closest to the question, names scrubbed. -> text block or ''.
   */
  async function relevantFor(query, { k = 3 } = {}) {
    // v1.199: go-bys count once their text was read; the others are read in the background for next time.
    const all = await items().catch(() => []);
    if (all.some((i) => i.source === 'other' && !i.ready)) readGoBys();
    const list = all.filter((i) => i.source !== 'other' || (i.ready && !i.empty));
    if (!list.length) return '';
    const dirs = await texts(list.filter((i) => i.category === 'directives' && i.always).map((i) => i.path)).catch(() => []);
    // The closest passages first, then the names in those swapped, as found in their whole document.
    const ex = await texts(list.filter((i) => (L().category(i.category) || {}).role === 'example').map((i) => i.path)).catch(() => []);
    const passages = ex.flatMap((d, doc) => d.text.split(/\n\s*\n/).map((t) => t.trim()).filter((t) => t.length > 60).map((text) => ({ title: `${doc + 1}`, text, doc })));
    const picked = (passages.length && root.CVText ? CVText.createIndex(passages).search(String(query || ''), k) : [])
      .map((x) => ({ title: x.title, text: root.CVPii.redact(x.text, root.CVPii.scan(x.text, { known: termsFor(ex[x.doc].text) })).text }));
    const parts = [
      ...dirs.map((d) => `### Directive: ${d.title}\n${d.text.length > 1500 ? `${d.text.slice(0, 1480)} …[shortened]` : d.text}`),
      ...picked.map((x) => `### Example: ${x.title}\n${x.text}`),
    ];
    return parts.length ? `## From your templates and go-bys (how to write, and rules to follow; NOT facts of this case)\n${parts.join('\n\n')}` : '';
  }

  /* ---------------- Vault → Terminology (v1.183) ---------------- */

  function termsSection() {
    const { h, toast, Save } = ui;
    const T = () => root.CVTerms;
    const box = h('div', { class: 'terms-list' });
    const q = h('input', { type: 'search', placeholder: 'Search the terms', 'aria-label': 'Search the terms', autocomplete: 'off' });
    const term = h('input', { maxlength: 60, 'aria-label': 'Term', placeholder: 'Term (for example: zip)' });
    const meaning = h('input', { maxlength: 300, 'aria-label': 'Meaning', placeholder: 'What it means (for example: one ounce, about 28 grams)' });
    const kind = h('select', { 'aria-label': 'Kind' }, T().KINDS.map((k) => h('option', { value: k }, k)));
    const drugSel = h('select', { 'aria-label': 'Same as a drug', title: 'Drug slang only: the checks treat this word as that drug ("girl" in one report and "cocaine" in another are the same drug).' },
      h('option', { value: '' }, 'Not a drug name'), ...['cocaine', 'heroin', 'fentanyl', 'methamphetamine', 'cannabis', 'mdma', 'oxycodone', 'pcp'].map((d) => h('option', { value: d }, `Same as ${d}`)));
    const mine = () => T().mine();
    const save = (list) => Save.track('settings', () => Vault.updateSettings({ terms: list.map(T().normalize) }));
    const draw = () => {
      const words = q.value.trim().toLowerCase();
      const list = T().all(mine()).filter((x) => !words || `${x.term} ${x.meaning} ${x.kind}`.toLowerCase().includes(words))
        .sort((a, b) => T().KINDS.indexOf(a.kind) - T().KINDS.indexOf(b.kind) || a.term.localeCompare(b.term));
      box.replaceChildren(list.length ? h('table', { class: 'data-table terms-table' },
        h('thead', {}, h('tr', {}, ['Term', 'Meaning', 'Kind', ''].map((x) => h('th', {}, x)))),
        h('tbody', {}, list.map((x) => h('tr', { class: x.builtin ? 'builtin' : '' },
          h('td', {}, h('strong', {}, x.term)), h('td', {}, x.meaning, x.drug ? h('span', { class: 'muted small' }, ` · counts as ${x.drug}`) : ''),
          h('td', { class: 'muted small' }, x.kind),
          h('td', {}, x.builtin ? h('span', { class: 'muted small', title: 'Built in. Add the same term to change its meaning.' }, 'Built in')
            : h('button', { class: 'icon-btn danger-icon', type: 'button', title: `Remove ${x.term}`, onclick: async () => {
              try { await save(mine().filter((y) => String(y.term).toLowerCase() !== x.term.toLowerCase())); draw(); } catch { /* reported */ }
            } }, ui.icon('trash3'), h('span', { class: 'sr-only' }, `Remove ${x.term}`))))))) : h('p', { class: 'muted small' }, 'No term matches.'));
    };
    q.addEventListener('input', draw);
    const add = h('button', { class: 'btn small', type: 'button', icon: 'plus-lg', onclick: async () => {
      const t = term.value.trim(); const m = meaning.value.trim();
      if (!t || !m) return toast('Type the term and what it means.', 'error');
      const list = [...mine().filter((y) => String(y.term).toLowerCase() !== t.toLowerCase()), { term: t, meaning: m, kind: kind.value, ...(drugSel.value && kind.value === 'Drug slang' ? { drug: drugSel.value } : {}) }];
      try { await save(list); term.value = ''; meaning.value = ''; drugSel.value = ''; toast(`${t} added.`, 'success'); draw(); } catch { /* reported */ }
    } }, 'Add Term');
    draw();
    return h('section', { 'data-section': 'terms' },
      h('h3', {}, 'Terminology'),
      h('p', { class: 'muted small explain' }, 'Words of the trade and what they mean: drug and quantity slang, abbreviations, your statutes, local places. Only the terms a case uses go to the AI with it. Drug slang marked "Same as" a drug also counts as that drug in the consistency checks. Kept in vault.json on the SSD.'),
      h('div', { class: 'row terms-add' }, term, meaning, kind, drugSel, add),
      h('div', { class: 'row' }, q),
      box);
  }

  /* ---------------- Vault → Language Bank (v1.183) ---------------- */

  function languageSection() {
    const { h, toast, Save } = ui;
    const typeSel = h('select', { 'aria-label': 'Kind of warrant or subpoena' }, L().WARRANT_TYPES.map((t) => h('option', { value: t.key }, t.label)));
    const box = h('div', { class: 'bank-list' });
    const bank = () => (Array.isArray(Vault.data.settings.languageBank) ? Vault.data.settings.languageBank : []);
    const save = (list) => Save.track('settings', () => Vault.updateSettings({ languageBank: list }));
    const title = h('input', { maxlength: 120, 'aria-label': 'Paragraph title', placeholder: 'Title (for example: Training and experience)' });
    const text = h('textarea', { rows: 5, 'aria-label': 'Approved paragraph', placeholder: 'Paste the approved paragraph, word for word. Use [CONFIRM: …] for what changes each time.' });
    const draw = () => {
      const t = L().warrantType(typeSel.value);
      const list = bank().filter((x) => x.type === t.key);
      box.replaceChildren(
        h('p', { class: 'small' }, h('strong', {}, 'Required elements: '), t.elements.map((k) => L().elementCheck('', t.key).find((e) => e.key === k).label).join(' · ')),
        list.length ? h('ul', { class: 'plain-list bank-items' }, list.map((x) => h('li', { class: 'bank-item' },
          h('div', { class: 'bank-head' }, h('strong', {}, x.title || 'Paragraph'), h('div', { class: 'spacer' }),
            h('button', { class: 'icon-btn danger-icon', type: 'button', title: `Remove ${x.title || 'this paragraph'}`, onclick: async () => {
              try { await save(bank().filter((y) => y.id !== x.id)); draw(); } catch { /* reported */ }
            } }, ui.icon('trash3'), h('span', { class: 'sr-only' }, `Remove ${x.title || 'paragraph'}`))),
          h('p', { class: 'small bank-text' }, x.text))))
          : h('p', { class: 'muted small' }, 'No approved paragraphs for this kind yet. Add the ones your prosecutor\'s office or department gave you.'));
    };
    typeSel.addEventListener('change', draw);
    const add = h('button', { class: 'btn small', type: 'button', icon: 'plus-lg', onclick: async () => {
      if (!text.value.trim()) return toast('Paste the paragraph first.', 'error');
      const item = { id: `lb${Date.now().toString(36)}`, type: typeSel.value, title: title.value.trim(), text: text.value.trim() };
      try { await save([...bank(), item]); title.value = ''; text.value = ''; toast('Paragraph kept.', 'success'); draw(); } catch { /* reported */ }
    } }, 'Add Paragraph');
    draw();
    return h('section', { 'data-section': 'language' },
      h('h3', {}, 'Language Bank'),
      h('p', { class: 'muted small explain' }, 'Your approved wording for each kind of warrant and subpoena, from your prosecutor\'s office or department. Draft with AI uses it word for word where it fits, and checks the draft for each kind\'s required elements. CaseVault ships no legal wording. Kept in vault.json on the SSD.'),
      h('div', { class: 'row' }, ui.field('Kind', typeSel)),
      box,
      ui.field('Title', title), ui.field('Paragraph', text),
      h('div', { class: 'row' }, add));
  }

  /* ---------------- Settings → Templates ---------------- */

  let showType = '';
  const openFolders = new Set(); // stay open when Settings is drawn again

  function librarySection() {
    const { h, toast, Save } = ui;
    // A box opened from Settings takes its place; Settings opens again at Templates after it.
    const inSettings = () => !!document.querySelector('#dialog[open] .vault-panel');
    const backTo = (was) => { if (was && ui.showVaultPanel) ui.showVaultPanel('library'); };
    const box = h('div', { class: 'library-list' }, h('p', { class: 'muted small' }, 'Reading your templates…'));
    const input = h('input', { type: 'file', multiple: true, hidden: true, accept: '.docx,.pdf' });
    let into = null; // the folder Add was clicked on; null: sorted by name

    /** Why a file can't be a template, or ''. Looks inside: a renamed .doc isn't a .docx. */
    async function problemWith(f) {
      if (/\.doc$/i.test(f.name)) return 'is an old Word file (.doc). Open it in Word and use Save As → Word Document (.docx)';
      if (!/\.(docx|pdf)$/i.test(f.name)) return 'is not a Word (.docx) or PDF file';
      let head;
      try { head = new TextDecoder('latin1').decode(await f.slice(0, 1024).arrayBuffer()); } catch { return 'could not be read (is it a folder?)'; }
      if (/\.pdf$/i.test(f.name) ? !head.includes('%PDF-') : !head.startsWith('PK')) return 'could not be read: it is damaged, protected with a password, or not really that type';
      return '';
    }

    /** Dropped on a folder of Other Files: kept there, as anywhere else in Other Files. */
    async function addGoBys(files, folder) {
      const good = []; const bad = [];
      for (const f of files) { const why = await problemWith(f); if (why) bad.push(`${f.name} ${why}.`); else good.push(f); }
      if (bad.length) toast(`Not added: ${bad.slice(0, 3).join(' ')}${bad.length > 3 ? ` And ${bad.length - 3} more.` : ''}`, 'error', 12000);
      if (!good.length) return;
      try {
        for (const f of good) await Save.track('shared:other', () => Vault.addShared('other', folder, f));
        toast(`${good.length} file${good.length === 1 ? '' : 's'} added to Other Files${folder ? ` → ${folder}` : ''}.`, 'success', 4000);
        openFolders.add(GOBY + folder);
      } catch { /* reported by Save */ }
      draw();
    }

    // Kept exactly as it is. The names found in it are swapped for placeholders each time it is read for Draft with AI or Ask AI (texts(), relevantFor()).
    async function add(files, key = null) {
      if (isGoBy(key)) return addGoBys(files, key.slice(GOBY.length));
      const good = []; const bad = [];
      for (const f of files) { const why = await problemWith(f); if (why) bad.push(`${f.name} ${why}.`); else good.push(f); }
      if (bad.length) toast(`Not added: ${bad.slice(0, 3).join(' ')}${bad.length > 3 ? ` And ${bad.length - 3} more.` : ''}`, 'error', 12000);
      if (!good.length) return;
      const note = toast(`Copying ${good.length} file${good.length === 1 ? '' : 's'} to the SSD…`, 'info', 600000);
      const went = new Map(); let unsure = 0;
      try {
        for (const f of good) {
          const guess = key || L().guessCategory(f.name);
          if (!guess) unsure++;
          const cat = L().category(guess || 'other');
          const path = await Save.track('library', () => Vault.saveLibraryFile(cat.folder, f.name, f));
          await setMeta(path, { docType: L().docTypeFor(cat.key, f.name), always: cat.key === 'directives' });
          went.set(cat.label, (went.get(cat.label) || 0) + 1);
          openFolders.add(cat.key);
        }
      } catch { /* reported by Save */ } finally { note.remove(); }
      if (went.size) toast(`Added to ${[...went].map(([label, n]) => (n > 1 ? `${label} (${n})` : label)).join(', ')}.${unsure ? ` The name of ${unsure === 1 ? 'one' : unsure} didn't say what kind it is: choose it in Other.` : ''}`, unsure ? 'info' : 'success', unsure ? 9000 : 4000);
      draw();
    }
    const choose = (key) => { into = key; input.click(); };
    input.addEventListener('change', () => { const f = [...input.files]; input.value = ''; add(f, into); });

    const drop = h('div', { class: 'dropzone tpl-drop', tabindex: '0', role: 'button', 'aria-label': 'Add templates: drop finished Word or PDF documents, or press Enter to choose them', onclick: () => choose(null) },
      h('strong', {}, 'Drop finished documents here'), ' (Word or PDF) or ', h('span', { class: 'link' }, 'choose them'),
      h('span', { class: 'muted small block' }, 'Sorted by file name, for example "House Warrant - Example St.docx". Or drop a file on its folder below.'));
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(null); } });

    // One list of folders; the type list narrows them to what Draft with AI has of a document type.
    async function draw() {
      let list = [];
      let others = []; let folders = [];
      try { list = await libraryItems(); [others, folders] = await Promise.all([goBys({ all: true }), goByFolders()]); } catch (err) { if (FS.isDisconnectError(err)) return ui.onDriveLost(); }
      const off = goByOff();
      const used = others.filter((i) => !off.includes(i.folder));
      if (used.some((i) => !i.ready)) readGoBys();
      const examples = list.filter((i) => (L().category(i.category) || {}).role === 'example');
      const cover = L().DOC_TYPES.filter(([k]) => k !== 'any').map(([k, label]) => [k, label, [...examples, ...used.filter((i) => !i.empty)].filter((i) => i.docType === k).length]);
      const typeSel = h('select', { class: 'lib-type-filter', 'aria-label': 'Show', title: 'How many examples Draft with AI has of each document type. Choose one to show only those.' },
        h('option', { value: '' }, `All Types (${list.length + used.length} file${list.length + used.length === 1 ? '' : 's'})`),
        ...cover.map(([k, label, n]) => h('option', { value: k, selected: k === showType }, `${label}: ${n ? `${n} example${n === 1 ? '' : 's'}` : 'none yet'}`)));
      typeSel.addEventListener('change', () => { showType = typeSel.value; if (showType) { for (const i of examples) if (i.docType === showType) openFolders.add(i.category); for (const i of used) if (i.docType === showType) openFolders.add(GOBY + i.folder); } draw(); });
      box.replaceChildren(h('div', { class: 'lib-coverage' }, ui.field('Show', typeSel)), ...L().CATEGORIES.map((cat) => {
        const rows = list.filter((i) => i.category === cat.key && (!showType || (cat.role === 'example' && i.docType === showType)));
        if (!rows.length && (cat.legacy || showType)) return '';
        const open = openFolders.has(cat.key);
        return h('div', { class: `lib-group lib-folder${open ? ' open' : ''}`, 'data-kind': cat.key },
          h('div', { class: 'lib-folder-bar' },
            h('button', { class: 'lib-folder-head', type: 'button', 'aria-expanded': String(open), title: cat.hint, onclick: () => { if (open) openFolders.delete(cat.key); else openFolders.add(cat.key); draw(); } },
              ui.icon(open ? 'folder2-open' : 'folder'), h('span', { class: 'lib-folder-name' }, cat.label), h('span', { class: 'muted small' }, `${rows.length} file${rows.length === 1 ? '' : 's'}`),
              h('span', { class: 'lib-folder-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸')),
            cat.legacy ? null : h('button', { class: 'btn small ghost lib-folder-add', type: 'button', icon: 'plus-lg', title: `Add a Word or PDF file to ${cat.label}`, onclick: () => choose(cat.key) }, 'Add')),
          !open ? '' : rows.length ? h('ul', { class: 'lib-rows' }, rows.map((it) => row(it, cat))) : h('p', { class: 'muted small lib-empty' }, cat.hint));
      }).filter(Boolean), ...goByGroups(folders, others, off));
    }

    /** v1.199: the folders of Other Files: read where they are, each can be left out. */
    function goByGroups(folders, others, off) {
      const waiting = others.filter((i) => !i.ready && !off.includes(i.folder) && !readFailed.has(`${i.path}|${sigOf(i)}`)).length;
      const groups = folders.map((f) => {
        const key = GOBY + f.name;
        const on = !off.includes(f.name);
        const rows = others.filter((i) => i.folder === f.name && (!showType || i.docType === showType));
        if (showType && !rows.length) return '';
        const open = openFolders.has(key);
        const use = h('input', { type: 'checkbox', checked: on, 'aria-label': `Use ${f.label} as go-bys` });
        use.addEventListener('change', async () => {
          const next = use.checked ? goByOff().filter((x) => x !== f.name) : [...new Set([...goByOff(), f.name])];
          try { await Save.track('settings', () => Vault.updateSettings({ goByOff: next })); } catch { /* reported */ }
          draw();
        });
        return h('div', { class: `lib-group lib-folder lib-goby${open ? ' open' : ''}${on ? '' : ' off'}`, 'data-kind': key },
          h('div', { class: 'lib-folder-bar' },
            h('button', { class: 'lib-folder-head', type: 'button', 'aria-expanded': String(open), title: `Other Files → ${f.label}`, onclick: () => { if (open) openFolders.delete(key); else openFolders.add(key); draw(); } },
              ui.icon(open ? 'folder2-open' : 'folder'), h('span', { class: 'lib-goby-name' }, f.label), h('span', { class: 'muted small' }, `${rows.length} Word or PDF file${rows.length === 1 ? '' : 's'}`),
              h('span', { class: 'lib-folder-caret', 'aria-hidden': 'true' }, open ? '▾' : '▸')),
            h('label', { class: 'check-row small lib-goby-use', title: 'Off: the AI does not read this folder, and its files are not offered for a new report.' }, use, h('span', {}, 'Go-Bys')),
            h('button', { class: 'btn small ghost lib-folder-add', type: 'button', icon: 'plus-lg', title: `Add a Word or PDF file to Other Files → ${f.label}`, onclick: () => choose(key) }, 'Add')),
          !open ? '' : rows.length ? h('ul', { class: 'lib-rows' }, rows.map((it) => goByRow(it, on))) : h('p', { class: 'muted small lib-empty' }, 'No Word or PDF files here yet.'));
      }).filter(Boolean);
      if (!groups.length) return [];
      return [h('div', { class: 'lib-goby-head' }, h('h4', {}, 'Go-Bys From Other Files'),
        h('p', { class: 'muted small explain' }, 'Signed, approved or served documents you keep in Other Files on the Overview. They are read where they are, so there is nothing to copy. Draft with AI uses them before your templates.'),
        waiting ? h('p', { class: 'small lib-goby-wait', role: 'status' }, `Reading ${waiting} file${waiting === 1 ? '' : 's'} in the background. A scan takes longer the first time. You can keep working.`) : null), ...groups];
    }
    function goByRow(it, on) {
      const type = h('select', { class: 'lib-type', 'aria-label': `What ${it.name} is`, title: 'What this is an example of. Draft with AI picks examples of the document type you are writing.' },
        L().DOC_TYPES.map(([k, label]) => h('option', { value: k, selected: k === it.docType }, label)));
      type.addEventListener('change', () => setMeta(it.path, { docType: type.value }).catch(() => {}));
      const state = !on ? '' : it.empty ? 'No text found' : it.ready ? '' : readFailed.has(`${it.path}|${sigOf(it)}`) ? 'Could not be read' : 'Not read yet';
      const icon = (name, title, label, onclick) => h('button', { class: 'icon-btn', type: 'button', title, onclick }, ui.icon(name), h('span', { class: 'sr-only' }, label));
      return h('li', { class: 'lib-row' },
        h('button', { class: 'lib-name lib-open', type: 'button', title: `Open ${it.name} as it was saved`, onclick: () => view(it) }, ui.icon(fileIcon(it.name)), h('span', {}, it.name)),
        h('span', { class: 'lib-picks' }, state ? h('span', { class: 'muted small lib-goby-state' }, state) : null, type),
        h('span', { class: 'lib-acts' },
          on && !it.empty ? h('button', { class: 'btn small ghost lib-use', type: 'button', icon: 'file-earmark-plus', title: 'Start a new report from it in the case you have open.', onclick: () => use(it) }, 'Use') : null,
          icon('download', 'Save a copy of the file on this computer', `Download ${it.name}`, () => download(it)),
          icon('eye', 'Show the text CaseVault reads from it', `Show the text of ${it.name}`, () => showText(it)),
          icon('pencil-square', 'Give the file another name, here and in Other Files', `Rename ${it.name}`, () => rename(it))));
    }
    const fileIcon = (name) => (/\.pdf$/i.test(name) ? 'file-earmark-pdf' : /\.docx?$/i.test(name) ? 'file-earmark-word' : /\.(xlsx|csv)$/i.test(name) ? 'file-earmark-spreadsheet' : /\.(jpe?g|png)$/i.test(name) ? 'file-earmark-image' : 'file-earmark-text');

    function row(it, cat) {
      const type = h('select', { class: 'lib-type', 'aria-label': `What ${it.name} is`, title: 'What this is an example of. Draft with AI picks examples of the document type you are writing.' },
        L().DOC_TYPES.map(([k, label]) => h('option', { value: k, selected: k === it.docType }, label)));
      type.addEventListener('change', () => setMeta(it.path, { docType: type.value }).catch(() => {}));
      const always = h('input', { type: 'checkbox', checked: it.always });
      always.addEventListener('change', () => setMeta(it.path, { always: always.checked }).catch(() => {}));
      const move = h('select', { class: 'lib-move', 'aria-label': `Kind of ${it.name}`, title: 'What kind it is. Choose another to move it there.' }, folderOptions(cat.key));
      move.addEventListener('change', async () => {
        try {
          const to = await Save.track('library', () => Vault.moveLibraryFile(it.path, L().category(move.value).folder));
          await setMeta(to, { docType: it.docType, always: move.value === 'directives' ? true : it.always });
          openFolders.add(move.value);
          draw();
        } catch { /* reported */ }
      });
      const icon = (name, title, label, onclick, cls = '') => h('button', { class: `icon-btn ${cls}`, type: 'button', title, onclick }, ui.icon(name), h('span', { class: 'sr-only' }, label));
      return h('li', { class: 'lib-row' },
        h('button', { class: 'lib-name lib-open', type: 'button', title: `Open ${it.name} as it was saved`, onclick: () => view(it) }, ui.icon(fileIcon(it.name)), h('span', {}, it.name.replace(/\.(md|txt)$/i, ''))), // v1.27: no .md
        h('span', { class: 'lib-picks' },
          cat.role !== 'example' ? h('label', { class: 'check-row small', title: 'Send this directive with every Draft with AI.' }, always, h('span', {}, 'Always use')) : cat.type ? null : type,
          move),
        h('span', { class: 'lib-acts' },
          cat.role === 'example' && READABLE.test(it.name) ? h('button', { class: 'btn small ghost lib-use', type: 'button', icon: 'file-earmark-plus', title: 'Start a new report from it in the case you have open.', onclick: () => use(it) }, 'Use') : null,
          icon('download', 'Save a copy of the file on this computer', `Download ${it.name}`, () => download(it)),
          icon('eye', 'Show the text CaseVault reads from it', `Show the text of ${it.name}`, () => showText(it)),
          icon('pencil-square', 'Give the file another name', `Rename ${it.name}`, () => rename(it)),
          icon('trash3', 'Delete it from the SSD', `Delete ${it.name}`, async () => {
            const was = inSettings();
            if (!(await ui.confirmDialog({ title: 'Delete This Template?', message: `"${it.name}" will be deleted from CaseVault-Data\\library on the SSD.`, confirmText: 'Delete', danger: true }))) return backTo(was);
            try { await Save.track('library', () => Vault.deleteLibraryFile(it.path)); draw(); } catch { /* reported */ }
            return backTo(was);
          }, 'danger-icon')));
    }

    async function rename(it) {
      const was = inSettings();
      await renameDialog(it.path, it.name);
      if (was) backTo(was); else draw();
    }

    // Use: a new report in the open case from this file, then open it.
    async function use(it) {
      const id = ui.state.caseId;
      if (!id || Vault.isArchived(id)) return toast('Open a case first (not an archived one), then use the template.', 'error');
      const note = toast(`Reading ${it.name}…`, 'info', 600000);
      try {
        const slug = await startReport(id, it);
        const d = document.getElementById('dialog');
        if (d && d.open) d.close();
        ui.go(id, 'reports', slug);
      } catch (err) { toast(`Could not use ${it.name}: ${err.message}.`, 'error', 8000); } finally { note.remove(); }
    }

    async function download(it) {
      try {
        const file = await readFileOf(it.path);
        if (!file) throw new Error('it is not there any more');
        if (window.showSaveFilePicker) {
          const handle = await window.showSaveFilePicker({ suggestedName: it.name });
          const w = await handle.createWritable(); await w.write(file); await w.close();
          toast(`Saved ${handle.name}.`, 'success');
          return;
        }
        const url = URL.createObjectURL(file);
        const a = h('a', { href: url, download: it.name, hidden: true });
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      } catch (err) { if (err.name !== 'AbortError') toast(`Could not save ${it.name}: ${err.message}`, 'error'); }
    }

    /** v1.188: the file as it was saved, in CaseVault's viewer: a PDF in the PDF viewer, Word as a
     * page, Markdown formatted. Settings opens again at Templates after. */
    async function view(it) {
      const was = inSettings();
      await ui.previewFile({ readFile: () => readFileOf(it.path), where: 'library', formatted: true,
        pathText: `${Vault.root.name}\\${isGoBy(it.path) ? `shared\\other\\${it.folder ? `${it.folder}\\` : ''}${it.name}` : `library\\${it.path.split('/').join('\\')}`}` }, it.name);
      backTo(was);
    }

    async function showText(it) {
      const was = inSettings();
      const pre = h('pre', { class: 'lib-text' }, 'Reading…');
      const d = ui.openDialog((close) => h('div', { class: 'lib-preview' },
        h('div', { class: 'preview-head' }, h('h2', {}, it.name), h('div', { class: 'spacer' }), h('button', { class: 'btn', type: 'button', onclick: () => close() }, 'Close')),
        h('p', { class: 'muted small explain' }, 'This is the text CaseVault reads from this file. The AI gets it with the names, numbers and addresses CaseVault recognizes swapped for placeholders.'), pre));
      try { const t = await textOf(it.path); pre.textContent = t.trim() ? t : '(No text found. A scanned PDF needs OCR: open it once in a case, or save it as text.)'; } catch (err) { pre.textContent = `Could not read it: ${err.message}`; }
      await d;
      backTo(was);
    }

    // While the go-bys are read, the list keeps up (every few seconds, and not under an open list).
    let due = null;
    const onStep = () => {
      if (!box.isConnected) { stepListeners.delete(onStep); return; }
      if (due) return;
      due = setTimeout(() => { due = null; if (!box.isConnected) return; if (box.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') onStep(); else draw(); }, 2500);
    };
    stepListeners.add(onStep);

    draw();
    const section = h('section', { 'data-section': 'library' },
      h('h3', {}, 'Templates'),
      h('p', { class: 'muted small explain' }, 'Your finished documents, as Word or PDF files. Drop one in and it works two ways: start a new report from it (Use, or New Report → Template), and Draft with AI learns your wording from it. Names, numbers and addresses CaseVault recognizes in it are swapped for placeholders before the AI reads it. Directives are rules the AI follows. Kept in CaseVault-Data\\library on the SSD; only the AI on this computer reads them.'),
      drop, input, box);
    // Drop on a folder: that kind. Anywhere else in this section: sorted by name.
    const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
    const clear = () => section.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
    const targetOf = (e) => e.target.closest('.lib-folder:not([data-kind="warrants"])') || drop;
    section.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); const t = targetOf(e); if (!t.classList.contains('over')) { clear(); t.classList.add('over'); } });
    section.addEventListener('dragleave', (e) => { if (!section.contains(e.relatedTarget)) clear(); });
    section.addEventListener('drop', (e) => { if (!hasFiles(e)) return; e.preventDefault(); const key = targetOf(e).dataset.kind || null; clear(); add([...e.dataTransfer.files], key); });
    return section;
  }

  /* ---------------- Vault → AI writing behavior ---------------- */

  function behaviorSection() {
    const { h, toast, Save } = ui;
    const box = h('div', {});
    const settings = () => Vault.data.settings;
    const saveAll = (list, def) => Save.track('settings', () => Vault.updateSettings({ aiBehaviors: list, ...(def ? { aiBehaviorDefault: def } : {}) }));

    function draw(selectedId) {
      const list = L().behaviorsOf(settings());
      const def = L().defaultBehaviorId(settings());
      const pick = h('select', { 'aria-label': 'Behavior' }, list.map((b) => h('option', { value: b.id, selected: b.id === (selectedId || def) }, `${b.name}${b.id === def ? ' · Default' : ''}`)));
      const name = h('input', { maxlength: 80, 'aria-label': 'Name' });
      const prompt = h('textarea', { rows: 9, class: 'behavior-prompt', 'aria-label': 'Instruction prompt', spellcheck: 'true' });
      const load = () => { const b = list.find((x) => x.id === pick.value); name.value = b.name; prompt.value = b.prompt; restoreBtn.hidden = !b.builtin; delBtn.hidden = !!b.builtin; };
      const current = () => list.find((x) => x.id === pick.value);
      const restoreBtn = h('button', { class: 'btn small', type: 'button', icon: 'arrow-counterclockwise', title: 'Put this built-in behavior back to how CaseVault ships it.', onclick: async () => {
        const saved = (settings().aiBehaviors || []).filter((x) => x.id !== pick.value);
        try { await saveAll(saved); toast('Restored.', 'success'); draw(pick.value); } catch { /* reported */ }
      } }, 'Restore original');
      const delBtn = h('button', { class: 'btn small danger-ghost ghost', type: 'button', icon: 'trash3', onclick: async () => {
        const saved = (settings().aiBehaviors || []).filter((x) => x.id !== pick.value);
        try { await saveAll(saved, def === pick.value ? 'dea6' : null); draw(); } catch { /* reported */ }
      } }, 'Delete');
      pick.addEventListener('change', load);
      load();
      box.replaceChildren(
        h('div', { class: 'row' }, ui.field('Behavior', pick),
          h('button', { class: 'btn small', type: 'button', icon: 'plus-lg', onclick: async () => {
            const id = `custom-${Date.now().toString(36)}`;
            const saved = [...(settings().aiBehaviors || []), { id, name: 'My behavior', prompt: current().prompt }];
            try { await saveAll(saved); draw(id); } catch { /* reported */ }
          } }, 'New')),
        ui.field('Name', name),
        ui.field('Instruction prompt', prompt, '', 'How the AI writes.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn small', type: 'button', icon: 'check2', title: 'Draft with AI starts with this behavior selected.', onclick: async () => {
            try { await saveAll(settings().aiBehaviors || [], pick.value); toast(`${current().name} is the default.`, 'success'); draw(pick.value); } catch { /* reported */ }
          } }, 'Make Default'),
          restoreBtn, delBtn, h('div', { class: 'spacer' }),
          h('button', { class: 'btn primary vault-save', type: 'button', icon: 'save', onclick: async () => {
            const b = current();
            const saved = (settings().aiBehaviors || []).filter((x) => x.id !== b.id);
            saved.push({ id: b.id, name: name.value.trim() || b.name, prompt: prompt.value });
            try { await saveAll(saved); toast('Behavior saved.', 'success'); draw(b.id); } catch { /* reported */ }
          } }, 'Save behavior')));
    }
    draw();
    return h('section', { 'data-section': 'behavior' },
      h('h3', {}, 'AI writing behavior'),
      h('p', { class: 'muted small explain' }, 'The instruction prompt that tells the AI how to write. DEA-6 style is the default; choose another in Draft with AI, edit these, or add your own. Saved in vault.json on the SSD.'),
      box);
  }

  function init(kit) { ui = kit; }

  root.CVLibraryUI = { init, items, texts, librarySection, behaviorSection, termsSection, languageSection, relevantFor, addFromReport, scrubScan, goBys, readGoBys, renameFile, renameDialog, GOBY, templates, templateOptions, templateText, startReport, saveAsWord, blankOut, hasPlaceholders };
})(this);
