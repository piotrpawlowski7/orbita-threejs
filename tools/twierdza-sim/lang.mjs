// node lang.mjs: every text of the game has an English version, sentences keep their values, and nothing in the dictionary is left over
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const here = new URL('.', import.meta.url).pathname, out = join(mkdtempSync(join(tmpdir(), 'td-')), 'c.mjs');
execFileSync('node', [here + 'extract.mjs', out]);
const G = await import(out), html = readFileSync(here + '../../zamrok/index.html', 'utf8'), win = {};
new (class { constructor() { const src = readFileSync(here + '../../zamrok/lang-en.js', 'utf8'); const lines = src.split('\n').filter((l) => /^ {2}"/.test(l)); win.EN = JSON.parse('{' + lines.join('\n').replace(/,\s*$/, '') + '}'); } })();
const EN = win.EN, need = new Set(), words = /[a-ząćęłńóśźż]{2}/i;
const add = (...v) => { for (const x of v) if (typeof x === 'string' && words.test(x)) need.add(x); };
for (const m of G.MAPS) add(m.name === 'Arena' ? '' : m.name, m.rule, m.blurb);
add(...G.ALL_BOSSES);
for (const k of G.ADV_KEYS) { add(G.TOWERS[k].name, G.TOWERS[k].role); for (const s of G.SPECS[k].of) add(s.name, s.desc); }
for (const o of [...G.COMBOS, ...Object.values(G.ENEMIES), ...Object.values(G.SPELLS), ...Object.values(G.SKILLS), ...Object.values(G.GOALS), ...Object.values(G.MUTATORS), ...Object.values(G.CARDS), ...Object.values(G.RARITY), ...Object.values(G.DIFFS)]) add(o.name, o.desc, o.tip, o.text);
for (const m of Object.values(G.MODES)) add(...m);
const view = html.slice(html.indexOf('/*CORE-END*/')), body = html.slice(html.indexOf('<body>'), html.indexOf('<script src'));
for (const m of body.matchAll(/title="([^"]+)"/g)) if (!/GPU Lab/.test(m[1])) add(m[1]);
// sentences with values: tr`…${…}…`
for (let i = view.indexOf('tr`'); i >= 0; i = view.indexOf('tr`', i + 3)) {
  let j = i + 3, key = '';
  while (view[j] !== '`') {
    if (view.startsWith('${', j)) { let d = 1; j += 2; while (d) { if (view[j] === '`') { j++; let e = 0; while (view[j] !== '`' || e) { if (view.startsWith('${', j)) e++; else if (view[j] === '}' && e) e--; j++; } } else if (view[j] === '{') d++; else if (view[j] === '}') d--; j++; } key += '{}'; } else if (view[j] === '\\') { key += view[j + 1] === 'n' ? '\n' : view[j + 1]; j += 2; } else key += view[j++];
  }
  if (/[a-ząćęłńóśźż]/i.test(key) && (words.test(key) || EN[key]) && !/^[^a-z]*(BOSS|ZAMROK)/.test(key)) need.add(key);
}
const polish = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
for (const m of view.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) if (polish.test(m[1]) && !/^(PL|Język)/.test(m[1])) need.add(m[1]);
const counted = new Set([...view.matchAll(/plural\([^,]+(?:\([^)]*\))?, '([^']+)', '([^']+)', '([^']+)'\)/g)].flatMap((m) => m.slice(1))); // these go through EN_PLURAL
const missing = [...need].filter((k) => EN[k] == null && !counted.has(k)), skip = /^(ZAMROK|TOWER)/;
const plain = [...view.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map((m) => m[1].replace(/\\n/g, '\n'));
const extra = Object.keys(EN).filter((k) => !need.has(k) && !plain.includes(k) && !k.includes('poziomu 4'));
const holes = Object.entries(EN).filter(([k, v]) => (k.match(/\{\}/g) || []).length !== new Set(v.match(/\{\d\}/g) || []).size);
const left = Object.entries(EN).filter(([, v]) => polish.test(v));
const bad = missing.filter((k) => !skip.test(k));
for (const [n, l] of [['MISSING', bad], ['LEFT OVER', extra], ['LOST VALUES', holes.map((x) => x[0])], ['POLISH IN ENGLISH', left.map((x) => x[0])]]) if (l.length) console.log(n, l);
const fail = bad.length + holes.length + left.length + extra.length;
console.log(fail ? `${fail} language problems` : `language: ${Object.keys(EN).length} texts, all translated`);
process.exit(fail ? 1 : 0);
