// node extract.mjs <out.mjs> [index.html | git-rev]: pulls the DOM-free game rules out of zamrok/index.html as a module
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
const [out, src] = process.argv.slice(2);
const page = 'zamrok/index.html', before = 'twierdza-hd/index.html', // the folder's name up to release 6
  root = new URL('../../', import.meta.url).pathname;
const html = !src ? fs.readFileSync(root + page, 'utf8') : fs.existsSync(src) ? fs.readFileSync(src, 'utf8')
  : execFileSync('git', ['show', `${src}:${src === '6a7099e' ? before : page}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
const core = html.slice(html.indexOf('/*CORE-START*/'), html.indexOf('/*CORE-END*/'));
const names = [...core.matchAll(/^(?:const|function) ([A-Za-z_0-9]+)/gm)].map((m) => m[1]);
fs.writeFileSync(out, `${core}\nexport { ${[...new Set(names)].join(', ')} };\nexport const G_ = () => ({ MAP, COLS, ROWS, WAVES, BOSSES, PATH, PATHS });\n`);
console.log('wrote', out);
