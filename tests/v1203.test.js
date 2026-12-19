// v1.203: the scheme's colors are shared tokens in css/theme.css, each defined for light and for
// both dark-mode paths (the system setting and the toggle); the old hard-coded colors are gone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

const TOKENS = ['--c-orange', '--c-gold', '--c-gold-strong', '--c-slate', '--c-slate-strong', '--on-grp', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--grp-${n}`)];

test('each shared color is defined for light and for both dark paths', () => {
  const css = read('css/theme.css');
  const light = css.slice(0, css.indexOf('@media (prefers-color-scheme: dark)'));
  const sys = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf(':root[data-theme="dark"]'));
  const toggle = css.slice(css.indexOf(':root[data-theme="dark"]'));
  for (const t of TOKENS) {
    for (const [name, part] of [['light', light], ['dark (system)', sys], ['dark (toggle)', toggle]]) assert.match(part, new RegExp(`${t}:\\s*#[0-9a-f]{3,6}`), `${t} in ${name}`);
  }
  for (const t of ['--bar-navy', '--bar-slate', '--bar-gray', '--on-bar']) assert.match(light, new RegExp(`${t}:`), t);
});

test('the old hard-coded colors are gone from the app styles and the Mission palette', () => {
  const css = read('css/app.css');
  for (const hex of ['#e8590c', '#d4a017', '#b8860b', '#2f6fdf', '#0f9d76', '#1e3a5f']) assert.ok(!css.toLowerCase().includes(hex), hex);
  const app = read('js/app.js');
  assert.match(app, /const GROUP_COLORS = \[1, 2, 3, 4, 5, 6, 7, 8\]\.map\(\(n\) => `var\(--grp-\$\{n\}\)`\);/);
  assert.match(app, /setProperty\('--grp-on', 'var\(--on-grp\)'\)/);
});
