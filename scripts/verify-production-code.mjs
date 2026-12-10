import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, relative, join } from 'node:path';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const baseline = JSON.parse(await readFile(join(root, 'docs/production-code-baseline.json'), 'utf8'));
const mismatches = [];
for (const [name, expected] of Object.entries(baseline.files)) {
  try { if (createHash('sha256').update(await readFile(join(root, name))).digest('hex') !== expected) mismatches.push(name); }
  catch { mismatches.push(name); }
}
for (const folder of ['apps/server/dist', 'packages/project-data/dist']) {
  for (const name of await readdir(join(root, folder), { recursive: true })) {
    if (name.endsWith('.js') && !Object.hasOwn(baseline.files, relative(root, join(root, folder, name)))) mismatches.push(`Unexpected module: ${folder}/${name}`);
  }
}
if (mismatches.length) { console.error('Production code differs:', ...mismatches.map(name => '\n  ' + name)); process.exitCode = 1; }
else console.log(`Matched ${Object.keys(baseline.files).length} files against ${baseline.release}`);
