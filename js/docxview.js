/* CaseVault — Word (.docx) files, read without Word: a preview inside CaseVault, and conversion to
 * Markdown (to import a Word document as a template).
 *
 * parse() turns word/document.xml (plus word/numbering.xml, for numbered vs bulleted lists) into a
 * small model:
 *   { type: 'heading', level, runs } · { type: 'para', runs, list: { ordered, level } | null }
 *   { type: 'table', rows: [[ [blocks…] per cell ]] } · { type: 'break' } (page break)
 *   runs: [{ text, b, i, u }], or a picture: [{ text: '', image: { id, w, h, alt } }] (v1.199)
 * render() draws that model as plain, safe HTML (textContent only: nothing in a document can run).
 * toMarkdown() writes it as CaseVault Markdown.
 *
 * Pure logic except render(), so the tests run it under Node.
 */
'use strict';

(function (root) {
  const X = typeof module !== 'undefined' && module.exports ? require('./checker/xfa.js') : root.CVXfa;

  const els = (n) => (n && n.children ? n.children.filter((c) => typeof c !== 'string') : []);
  const kid = (n, local) => els(n).find((c) => c.local === local);
  const attr = (n, name) => (n && n.attrs ? (n.attrs[`w:${name}`] ?? n.attrs[name]) : undefined);
  const on = (n) => !!n && !/^(false|0|none)$/i.test(attr(n, 'val') || '');

  /** numId -> { level -> ordered? } from numbering.xml. */
  function readNumbering(xml) {
    const out = new Map();
    if (!xml) return out;
    const rootEl = els(X.parseXml(xml))[0];
    const abstract = new Map();
    for (const a of els(rootEl).filter((e) => e.local === 'abstractNum')) {
      const levels = new Map();
      for (const l of els(a).filter((e) => e.local === 'lvl')) {
        const fmt = attr(kid(l, 'numFmt'), 'val') || 'bullet';
        levels.set(Number(attr(l, 'ilvl') || 0), fmt !== 'bullet' && fmt !== 'none');
      }
      abstract.set(attr(a, 'abstractNumId'), levels);
    }
    for (const n of els(rootEl).filter((e) => e.local === 'num')) {
      out.set(attr(n, 'numId'), abstract.get(attr(kid(n, 'abstractNumId'), 'val')) || new Map());
    }
    return out;
  }

  const find = (n, local) => { for (const c of els(n)) { if (c.local === local) return c; const x = find(c, local); if (x) return x; } return null; };
  /** v1.199: the pictures in a run: new Word (w:drawing) or old (w:pict). Size in pixels. */
  function picturesOf(node) {
    const out = [];
    const take = (n) => {
      if (n.local === 'drawing') {
        for (const box of els(n)) {
          const size = kid(box, 'extent');
          const px = (k) => Math.round(Number(attr(size, k) || 0) / 9525) || 0;
          const blips = [];
          const look = (x) => { for (const c of els(x)) { if (c.local === 'blip') blips.push(c); else look(c); } };
          look(box);
          const alt = attr(kid(box, 'docPr'), 'descr') || '';
          for (const b of blips) { const id = b.attrs['r:embed'] || b.attrs['r:link']; if (id) out.push({ id, w: blips.length === 1 ? px('cx') : 0, h: blips.length === 1 ? px('cy') : 0, alt }); }
        }
      } else if (n.local === 'pict' || n.local === 'object') {
        const data = find(n, 'imagedata');
        const id = data && (data.attrs['r:id'] || data.attrs['r:embed']);
        const style = String((find(n, 'shape') || { attrs: {} }).attrs.style || '');
        const pt = (k) => { const m = new RegExp(`(?:^|;)\\s*${k}:\\s*([\\d.]+)(pt|in|px)?`).exec(style); return m ? Math.round(Number(m[1]) * ({ in: 96, px: 1 }[m[2]] || 96 / 72)) : 0; };
        if (id) out.push({ id, w: pt('width'), h: pt('height'), alt: '' });
      } else if (n.local === 'AlternateContent') {
        // The same picture twice, for new and old Word: the first one that has any.
        for (const c of els(n)) { const before = out.length; els(c).forEach(take); if (out.length > before) break; }
      }
    };
    take(node);
    return out;
  }

  function runsOf(p) {
    const runs = [];
    const walk = (node, fmt) => {
      for (const c of els(node)) {
        if (c.local === 'r') {
          const pr = kid(c, 'rPr');
          const f = { b: fmt.b || on(kid(pr, 'b')), i: fmt.i || on(kid(pr, 'i')), u: fmt.u || (!!kid(pr, 'u') && attr(kid(pr, 'u'), 'val') !== 'none') };
          for (const t of els(c)) {
            if (t.local === 't') runs.push({ text: t.children.filter((x) => typeof x === 'string').join(''), ...f });
            else if (t.local === 'tab') runs.push({ text: '\t', ...f });
            else if (t.local === 'br' && attr(t, 'type') !== 'page') runs.push({ text: '\n', ...f });
            else if (t.local === 'noBreakHyphen') runs.push({ text: '-', ...f });
            else for (const image of picturesOf(t)) runs.push({ text: '', b: false, i: false, u: false, image });
          }
        } else if (c.local === 'del' || c.local === 'moveFrom' || c.local === 'pPr' || c.local === 'instrText') {
          // deleted text (tracked changes), paragraph settings, field codes: not shown
        } else {
          walk(c, fmt); // hyperlink, ins, smartTag, fldSimple, sdt/sdtContent…
        }
      }
    };
    walk(p, { b: false, i: false, u: false });
    // Merge neighbours with the same formatting.
    return runs.reduce((out, r) => {
      const last = out[out.length - 1];
      if (last && !last.image && !r.image && last.b === r.b && last.i === r.i && last.u === r.u) last.text += r.text;
      else out.push({ ...r });
      return out;
    }, []).filter((r) => r.text || r.image);
  }

  function blocksOf(container, numbering) {
    const out = [];
    for (const c of els(container)) {
      if (c.local === 'p') {
        const pr = kid(c, 'pPr');
        const style = String(attr(kid(pr, 'pStyle'), 'val') || '');
        const hasPageBreak = JSON.stringify(c).includes('"w:type":"page"');
        const runs = runsOf(c);
        const numPr = kid(pr, 'numPr');
        let heading = 0;
        const hm = /^(?:heading|berschrift|titre|titulo|kop)\s*(\d)$/i.exec(style.replace(/\s+/g, ''));
        if (hm) heading = Math.min(6, Number(hm[1]));
        else if (/^title$/i.test(style)) heading = 1;
        else if (/^subtitle$/i.test(style)) heading = 2;
        const words = runs.some((r) => r.text); // a picture alone is neither a heading nor a list item
        if (heading && words) out.push({ type: 'heading', level: heading, runs });
        else if ((numPr || /^list/i.test(style)) && (words || !runs.length)) {
          const level = Number(attr(kid(numPr, 'ilvl'), 'val') || 0);
          const levels = numbering.get(attr(kid(numPr, 'numId'), 'val'));
          const ordered = levels ? !!levels.get(level) : /number/i.test(style);
          if (runs.length) out.push({ type: 'para', runs, list: { ordered, level } });
        } else out.push({ type: 'para', runs, list: null });
        if (hasPageBreak) out.push({ type: 'break' });
      } else if (c.local === 'tbl') {
        const rows = els(c).filter((r) => r.local === 'tr').map((tr) => els(tr).filter((tc) => tc.local === 'tc').map((tc) => blocksOf(tc, numbering)));
        out.push({ type: 'table', rows });
      } else if (c.local === 'sdt') {
        out.push(...blocksOf(kid(c, 'sdtContent'), numbering));
      }
    }
    return out;
  }

  /** document.xml (+ numbering.xml) -> blocks. Empty paragraphs are kept as spacing, trimmed at the ends. */
  function parse(documentXml, numberingXml = '') {
    const doc = els(X.parseXml(documentXml || ''))[0];
    const body = kid(doc, 'body') || (doc && doc.local === 'hdr' ? doc : null); // v1.199: or a page header
    if (!body) return [];
    const blocks = blocksOf(body, readNumbering(numberingXml));
    while (blocks.length && blocks[0].type === 'para' && !blocks[0].runs.length) blocks.shift();
    while (blocks.length && blocks[blocks.length - 1].type === 'para' && !blocks[blocks.length - 1].runs.length) blocks.pop();
    return blocks;
  }

  const plain = (runs) => runs.map((r) => r.text).join('');

  /** Blocks -> CaseVault Markdown (# headings, **bold**, *italic*, - and 1. lists; tables as lines). */
  function toMarkdown(blocks) {
    const md = (runs) => runs.map((r) => {
      const t = r.text.replace(/\t/g, ' ').replace(/\n/g, '  \n');
      if (!t.trim()) return t;
      const lead = t.match(/^\s*/)[0];
      const trail = t.match(/\s*$/)[0];
      let core = t.trim();
      if (r.u) core = `++${core}++`;
      if (r.b && r.i) core = `***${core}***`;
      else if (r.b) core = `**${core}**`;
      else if (r.i) core = `*${core}*`;
      return lead + core + trail;
    }).join('');
    const out = [];
    let prevList = false;
    const counters = [];
    for (const b of blocks) {
      if (b.type === 'heading') { out.push('', `${'#'.repeat(b.level)} ${plain(b.runs).trim()}`, ''); prevList = false; continue; }
      if (b.type === 'break') { out.push('', '---', ''); prevList = false; continue; }
      if (b.type === 'table') {
        out.push('');
        // A Markdown table: | a | b |, then |---|---| under the first row.
        const cols = Math.max(1, ...b.rows.map((r) => r.length));
        b.rows.forEach((row, k) => {
          const cellsText = Array.from({ length: cols }, (_, j) => (row[j] || []).map((x) => (x.runs ? md(x.runs) : '')).join(' ').trim().replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' '));
          out.push(`| ${cellsText.join(' | ')} |`);
          if (k === 0) out.push(`|${' --- |'.repeat(cols)}`);
        });
        out.push('');
        prevList = false;
        continue;
      }
      if (b.list) {
        const lvl = b.list.level;
        counters.length = lvl + 1;
        counters[lvl] = (counters[lvl] || 0) + 1;
        if (!prevList) out.push('');
        out.push(`${'   '.repeat(lvl)}${b.list.ordered ? `${counters[lvl]}.` : '-'} ${md(b.runs).trim()}`);
        prevList = true;
        continue;
      }
      counters.length = 0;
      const text = md(b.runs).trim();
      if (prevList) out.push('');
      out.push(text, '');
      prevList = false;
    }
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  }

  /**
   * Keep {{placeholders}} (and Word mail-merge style «placeholders») in one piece. Word often splits
   * "{{case.number}}" over several runs (spell check, a bold part); the placeholder takes the
   * formatting of its first character.
   */
  function joinPlaceholders(runs) {
    const owner = [];
    runs.forEach((r, i) => { for (let k = 0; k < r.text.length; k++) owner.push(i); });
    const text = plain(runs);
    for (const m of text.matchAll(/\{\{[^{}]*\}\}|«[^«»]*»/g)) for (let k = m.index + 1; k < m.index + m[0].length; k++) owner[k] = owner[m.index];
    const out = [];
    for (let k = 0; k < text.length; k++) {
      const last = out[out.length - 1];
      if (last && last.from === owner[k]) last.text += text[k];
      else out.push({ ...runs[owner[k]], text: text[k], from: owner[k] });
    }
    return out.map(({ from, ...r }) => r);
  }

  /** Blocks -> a CaseVault template (Markdown), with «x» turned into {{x}}. */
  function toTemplate(blocks) {
    const fix = (runs) => joinPlaceholders(runs).map((r) => ({ ...r, text: r.text.replace(/«\s*([^«»]*?)\s*»/g, '{{$1}}') }));
    const fixed = blocks.map((b) => {
      if (b.runs) return { ...b, runs: fix(b.runs) };
      if (b.rows) return { ...b, rows: b.rows.map((row) => row.map((cell) => cell.map((x) => (x.runs ? { ...x, runs: fix(x.runs) } : x)))) };
      return b;
    });
    return toMarkdown(fixed);
  }

  /** Blocks -> DOM, using only textContent (nothing in the document is treated as HTML). */
  function render(blocks, doc = root.document, picture = null) {
    const el = (tag, cls) => { const e = doc.createElement(tag); if (cls) e.className = cls; return e; };
    const runsEl = (parent, runs) => {
      for (const r of runs) {
        if (r.image) { const pic = picture && picture(r.image); if (pic) parent.append(pic); continue; }
        let node = doc.createTextNode(r.text);
        if (r.u) { const u = el('u'); u.append(node); node = u; }
        if (r.i) { const i = el('em'); i.append(node); node = i; }
        if (r.b) { const s = el('strong'); s.append(node); node = s; }
        parent.append(node);
      }
      return parent;
    };
    const frag = el('div', 'docx-body');
    let list = null;
    for (const b of blocks) {
      if (b.list) {
        const tag = b.list.ordered ? 'ol' : 'ul';
        if (!list || list.tagName.toLowerCase() !== tag || list.dataset.level !== String(b.list.level)) {
          list = el(tag);
          list.dataset.level = String(b.list.level);
          list.style.marginLeft = `${b.list.level * 1.5}em`;
          frag.append(list);
        }
        list.append(runsEl(el('li'), b.runs));
        continue;
      }
      list = null;
      if (b.type === 'heading') frag.append(runsEl(el(`h${Math.min(6, b.level + 1)}`), b.runs));
      else if (b.type === 'break') frag.append(el('hr', 'docx-page-break'));
      else if (b.type === 'table') {
        const t = el('table', 'docx-table');
        for (const row of b.rows) {
          const tr = el('tr');
          for (const cell of row) {
            const td = el('td');
            td.append(render(cell, doc, picture));
            tr.append(td);
          }
          t.append(tr);
        }
        frag.append(t);
      } else frag.append(b.runs.length ? runsEl(el('p'), b.runs) : el('p', 'docx-empty'));
    }
    return frag;
  }

  /* v1.199: a Word file as a page with its pictures (photos, seals, the letterhead in the page header).
   * The pictures are read from the file into memory; one linked from elsewhere is never fetched. */
  const PICTURES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
  /** A part's .rels -> Map(id -> { target: 'word/media/image1.png', type, external }). */
  function readRels(xml) {
    const out = new Map();
    for (const r of xml ? els(els(X.parseXml(xml))[0]) : []) {
      const a = r.attrs || {};
      const t = String(a.Target || '');
      const path = t.startsWith('/') ? t.slice(1) : `word/${t}`.split('/').reduce((p, x) => { if (x === '..') p.pop(); else if (x !== '.') p.push(x); return p; }, []).join('/');
      out.set(a.Id, { target: path, type: String(a.Type || '').split('/').pop(), external: /external/i.test(a.TargetMode || '') });
    }
    return out;
  }
  /** The first page's header part (the one for the first page when the document has its own). */
  function headerId(documentXml) {
    const sects = [];
    const look = (n) => { for (const c of els(n)) { if (c.local === 'sectPr') sects.push(c); else look(c); } };
    look(els(X.parseXml(documentXml || ''))[0]);
    const s = sects[0];
    const refs = els(s).filter((c) => c.local === 'headerReference');
    const of = (type) => refs.find((c) => (attr(c, 'type') || 'default') === type);
    const ref = (on(kid(s, 'titlePg')) && of('first')) || of('default');
    return ref ? ref.attrs['r:id'] : '';
  }
  /** -> { body: element, blocks, pictures }. buf: the .docx file's ArrayBuffer. */
  async function page(buf) {
    const E = root.CVExtract;
    const xml = await E.unzipEntry(buf, 'word/document.xml');
    if (!xml) throw new Error('This .docx file has no document body.');
    const numbering = await E.unzipEntry(buf, 'word/numbering.xml').catch(() => null);
    const relsOf = async (part) => readRels(await E.unzipEntry(buf, part.replace(/([^/]+)$/, '_rels/$1.rels')).catch(() => null));
    let pictures = 0;
    const draw = async (partXml, rels) => {
      const blocks = parse(partXml, numbering || '');
      const ids = new Set();
      const gather = (list) => { for (const b of list) { for (const r of b.runs || []) if (r.image) ids.add(r.image.id); for (const row of b.rows || []) row.forEach(gather); } };
      gather(blocks);
      const files = new Map();
      for (const id of ids) {
        const rel = rels.get(id);
        const type = rel && !rel.external && PICTURES[rel.target.split('.').pop().toLowerCase()];
        const bytes = type ? await E.unzipEntry(buf, rel.target, { bytes: true }).catch(() => null) : null;
        if (bytes) files.set(id, new Blob([bytes], { type }));
      }
      const picture = (im) => {
        const missing = () => { const s = root.document.createElement('span'); s.className = 'docx-nopic'; s.textContent = 'Picture not shown: open the file in Word to see it'; return s; };
        if (!files.has(im.id)) return missing();
        pictures++;
        const img = root.document.createElement('img');
        img.className = 'docx-pic'; img.alt = im.alt || 'Picture in the document';
        if (im.w) img.style.width = `${im.w}px`;
        const url = URL.createObjectURL(files.get(im.id));
        img.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
        img.addEventListener('error', () => { URL.revokeObjectURL(url); img.replaceWith(missing()); }, { once: true });
        img.src = url;
        return img;
      };
      return { blocks, el: render(blocks, root.document, picture) };
    };
    const rels = await relsOf('word/document.xml');
    const main = await draw(xml, rels);
    const head = rels.get(headerId(xml));
    if (head && !head.external) {
      const hx = await E.unzipEntry(buf, head.target).catch(() => null);
      const h = hx ? await draw(hx, await relsOf(head.target)) : null;
      if (h && h.blocks.some((b) => b.rows || (b.runs && b.runs.length))) { h.el.classList.add('docx-header'); main.el.prepend(h.el); main.blocks.push(...(main.blocks.length ? [] : h.blocks)); }
    }
    return { body: main.el, blocks: main.blocks, pictures };
  }

  const api = { parse, page, readRels, headerId, toMarkdown, toTemplate, joinPlaceholders, render, readNumbering, plain };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CVDocxView = api;
})(this);
