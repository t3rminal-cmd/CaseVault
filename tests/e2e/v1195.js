// v1.195: Needs Attention lists deadlines within 30, 60 and 90 days (not beyond); the Sidebar Style
// (Options → Display): Boxes, Tree, Color-Coded and Labeled Sections, kept on this PC; files and
// folders move a little under the pointer. All data is made up (Doe / Roe / Poe, Example City).
const boot = require('./boot.js');
const ok = (c, m) => console.log(c ? 'PASS' : 'FAIL', m);

(async () => {
  const { b, p, errs } = await boot(1440, 950);
  await p.evaluate(async () => {
    const add = (n) => { const d = new Date(); d.setDate(d.getDate() + n); const z = (x) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
    for (const n of [5, 25, 50, 80, 120]) {
      const c = await Vault.createCase({ number: `EX-D${n}`, subject: `Sam Roe ${n}` });
      await Vault.saveTimeline(c.id, { events: [{ id: `t${n}`, date: add(n), title: `Court date in ${n}`, kind: 'deadline', done: false }] });
    }
    await Vault.createOperation({ name: 'Quiet Op', number: 'OP-2' });
  });
  await p.evaluate(() => { location.hash = '#/x'; location.hash = '#/'; });
  await p.waitForSelector('.attention-row');

  // 1. Needs Attention: the week, then within 30, 60 and 90 days; 120 days out is not listed.
  const att = await p.evaluate(() => [...document.querySelectorAll('.attention-row')].map((r) => ({ cls: r.className, due: r.querySelector('.att-due').textContent, what: r.querySelector('.att-what').textContent })));
  const row = (n) => att.find((r) => r.what.includes(`Court date in ${n}`));
  ok(row(5) && /In 5 Days/.test(row(5).due), `5 days: ${row(5) && row(5).due}`);
  ok(row(25) && row(25).due === 'Within 30 Days' && /att-d30/.test(row(25).cls), `25 days: ${row(25) && row(25).due}`);
  ok(row(50) && row(50).due === 'Within 60 Days' && /att-d60/.test(row(50).cls), `50 days: ${row(50) && row(50).due}`);
  ok(row(80) && row(80).due === 'Within 90 Days' && /att-d90/.test(row(80).cls), `80 days: ${row(80) && row(80).due}`);
  ok(!row(120), 'a deadline 120 days out is not listed');
  ok(/5 items/.test(await p.textContent('.att-summary')) || /4 items/.test(await p.textContent('.att-summary')), `the summary: ${await p.textContent('.att-summary')}`);

  // 2. Hover: a folder on the home page lifts.
  await p.hover('.op-folder-tile');
  await p.waitForTimeout(350);
  const lift = await p.evaluate(() => getComputedStyle(document.querySelector('.op-folder-tile:hover')).transform);
  ok(lift && lift !== 'none', `the folder lifts under the pointer: ${lift}`);

  // 3. Options → Display → Sidebar Style: four choices on one row.
  await p.evaluate(() => { CVOptions.open(window.CaseVaultUI); });
  await p.waitForSelector('.side-choice');
  const choices = await p.evaluate(() => [...document.querySelectorAll('.side-choice')].map((x) => ({ t: x.textContent.trim(), top: Math.round(x.getBoundingClientRect().top), on: x.getAttribute('aria-checked') })));
  ok(choices.map((c) => c.t).join('|') === 'Tree|Boxes|Color-Coded|Labeled Sections' && new Set(choices.map((c) => c.top)).size === 1, `the choices, on one row: ${JSON.stringify(choices)}`);
  ok(choices[0].on === 'true' && await p.evaluate(() => document.documentElement.dataset.side === 'tree'), 'Tree is the default (v1.196)');
  await p.click('.side-choice[data-side="boxes"]');
  ok(await p.evaluate(() => document.documentElement.dataset.side === 'boxes' && localStorage.getItem('casevault-sidebar') === 'boxes'), 'Boxes is picked and kept on this PC');
  await p.click('.side-choice[data-side="tree"]');
  ok(await p.evaluate(() => document.documentElement.dataset.side === 'tree' && localStorage.getItem('casevault-sidebar') === null), 'Tree again: the default, nothing kept');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { location.hash = '#/operations'; });
  await p.waitForTimeout(600);
  // open both Missions in the case list
  for (const t of ['OP-1', 'OP-2']) { await p.click(`#sidebar .op-head:has-text("${t}") .op-chev`).catch(() => {}); await p.waitForTimeout(250); }
  const tree = await p.evaluate(() => {
    const g = document.querySelector('#case-list .mission-children .op-group');
    const li = document.querySelector('#case-list .mission-children > li');
    return { border: getComputedStyle(g).borderTopColor, line: getComputedStyle(li, '::before').borderLeftStyle };
  });
  ok(tree.border === 'rgba(0, 0, 0, 0)' && tree.line === 'solid', `Tree: no boxes, lines to each folder: ${JSON.stringify(tree)}`);

  // 4. Color-Coded: each Mission its own color.
  await p.evaluate(() => CVOptions.setSideStyle('color'));
  const colors = await p.evaluate(() => [...document.querySelectorAll('#case-list .mission-children > li > .op-group')].map((g) => getComputedStyle(g).borderLeftColor));
  ok(colors.length === 2 && colors[0] !== colors[1], `Color-Coded: the two Missions differ: ${colors.join(' / ')}`);

  // 5. Labeled Sections: each case tagged with its folder.
  await p.evaluate(() => CVOptions.setSideStyle('labels'));
  const tags = await p.evaluate(() => [...document.querySelectorAll('#case-list .op-cases .case-item')].map((a) => getComputedStyle(a, '::before').content));
  ok(tags.some((t) => /OP-1 · Example Op/.test(t)) && tags.some((t) => /General Files/.test(t)), `Labeled Sections: the folder tags: ${[...new Set(tags)].join(' | ')}`);
  const bar = await p.evaluate(() => getComputedStyle(document.querySelector('#case-list > li > .op-group.mission-group > .op-head')).backgroundColor);
  ok(bar === 'rgb(30, 58, 95)', `MISSIONS is a solid bar: ${bar}`);

  // 6. Kept after a reload; Boxes again puts it back as before.
  await p.reload(); await p.waitForTimeout(800);
  ok(await p.evaluate(() => document.documentElement.dataset.side) === 'labels', 'still Labeled Sections after a reload');
  await p.evaluate(() => CVOptions.setSideStyle('tree'));
  ok(await p.evaluate(() => document.documentElement.dataset.side === 'tree' && localStorage.getItem('casevault-sidebar') === null), 'Tree: back to the default');

  ok(!errs.length, `no page errors: ${errs.join(' | ')}`);
  await b.close();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
