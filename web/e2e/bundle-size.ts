// Bundle budget: fails if the JS needed for the first screen (or a main chunk) grows beyond e2e/budgets.json.
// Usage: node e2e/bundle-size.ts [buildDir]   (the build must have been made with `vite build --manifest`)
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BUILD_DIR, E2E_DIR } from './env.ts';

type Chunk = { file: string; name?: string; src?: string; isEntry?: boolean; imports?: string[]; dynamicImports?: string[] };

const dir = process.argv[2] ?? BUILD_DIR;
const manifestPath = join(dir, '.vite', 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`No ${manifestPath} – build with \`vite build --manifest\` first.`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, Chunk>;
const { bundle } = JSON.parse(readFileSync(join(E2E_DIR, 'budgets.json'), 'utf8')) as {
  bundle: { initialJs: number; initialEntries: string[]; initialOneOf?: string[]; chunks: Record<string, number> };
};

const kb = (file: string) => gzipSync(readFileSync(join(dir, file)), { level: 9 }).length / 1024;

// Static import closure of the entry points that load before the first screen.
const initial = new Set<string>();
const visit = (key: string) => {
  const c = manifest[key];
  if (!c) throw new Error(`manifest has no entry "${key}"`);
  if (initial.has(c.file)) return;
  initial.add(c.file);
  for (const i of c.imports ?? []) visit(i);
};
for (const e of bundle.initialEntries) visit(e);
// One of these (the UI language) is fetched at startup in parallel – count the biggest.
const closure = (key: string, seen = new Set<string>()): Set<string> => {
  const c = manifest[key];
  if (c && !seen.has(c.file) && !initial.has(c.file)) {
    seen.add(c.file);
    for (const i of c.imports ?? []) closure(i, seen);
  }
  return seen;
};
const sizeOf = (files: Set<string>) => [...files].reduce((s, f) => s + kb(f), 0);
const biggest = (bundle.initialOneOf ?? []).map((k) => closure(k)).sort((a, b) => sizeOf(b) - sizeOf(a))[0];
for (const f of biggest ?? []) initial.add(f);

const rows = [...initial].map((f) => ({ file: f, kb: kb(f) })).sort((a, b) => b.kb - a.kb);
const total = rows.reduce((s, r) => s + r.kb, 0);
const failures: string[] = [];

console.log('Initial JS (gzip):');
for (const r of rows) console.log(`  ${r.kb.toFixed(1).padStart(7)} KB  ${r.file}`);
console.log(`  ${total.toFixed(1).padStart(7)} KB  total (budget ${bundle.initialJs} KB)`);
if (total > bundle.initialJs) failures.push(`initial JS ${total.toFixed(1)} KB > ${bundle.initialJs} KB`);

const allJs = [...new Set(Object.values(manifest).map((c) => c.file))].filter((f) => f.endsWith('.js'));
for (const [name, budget] of Object.entries(bundle.chunks)) {
  const files = allJs.filter((f) => f.split('/').pop()!.startsWith(`${name}-`));
  if (!files.length) failures.push(`chunk "${name}" not found (rename in budgets.json?)`);
  for (const f of files) {
    const size = kb(f);
    const ok = size <= budget;
    console.log(`chunk ${name.padEnd(10)} ${size.toFixed(1).padStart(7)} KB / ${budget} KB ${ok ? 'ok' : 'OVER BUDGET'}  (${f})`);
    if (!ok) failures.push(`chunk ${f} ${size.toFixed(1)} KB > ${budget} KB`);
  }
}

if (failures.length) {
  console.error(`\nBundle budget FAILED:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log('\nBundle budget ok');
