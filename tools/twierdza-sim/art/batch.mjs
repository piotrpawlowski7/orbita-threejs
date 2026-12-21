// node batch.mjs jobs.json [concurrency] -- runs gen.mjs per job; env (key) inherited from --env-file
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
const jobs = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const only = process.argv[4] ? process.argv[4].split(',') : null;
const N = +(process.argv[3] || 4);
const STYLE_T = 'Hand-painted stylized fantasy game art for a premium tower defense game, crisp clean silhouette that reads well at small size, rich detailed materials, soft even lighting from directly above, no cast shadow. Strict orthographic top-down view (camera looking straight down from directly above). Single object perfectly centered, isolated on a fully transparent background, no text, no border, no ground.';
const queue = jobs.filter((j) => !only || only.includes(j.name));
const run = (j) => new Promise((res) => {
  const args = ['gen.mjs', j.style === false ? j.prompt : `${j.prompt} ${STYLE_T}`, '--name', j.name, '--size', j.size || '1K', '--aspect', j.aspect || '1:1'];
  if (j.transparent !== false) args.push('--transparent');
  for (const r of j.refs || []) args.push('--ref', r);
  const p = spawn('node', args, { env: { ...process.env, NB_ENDPOINT: 'https://generativelanguage.googleapis.com/v1beta/models' } });
  let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => { console.log(`[${j.name}] ${code ? 'FAIL' : 'ok'} ${out.trim().split('\n').slice(-2).join(' | ')}`); res(); });
});
const workers = Array.from({ length: N }, async () => { while (queue.length) await run(queue.shift()); });
await Promise.all(workers);
