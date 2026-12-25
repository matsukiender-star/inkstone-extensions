import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const BUMP = process.argv.includes('--bump');
const BLOCK =
  /(?:^|\n);\(function \(\) \{\n {2}var Source = module\.exports && module\.exports\.Source;\n {2}if \(typeof Source !== 'function'\) return;\n\n {2}var FLAGS = \{[^\n]*\};\n[\s\S]*?\n\}\)\(\);\n?/;

async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.name === 'index.js') yield p;
  }
}

const changed = [];
for (const dir of ['comics', 'anime', 'drama', 'novels']) {
  try { await stat(dir); } catch { continue; }
  for await (const file of walk(dir)) {
    const text = await readFile(file, 'utf8');
    if (!text.includes('var FLAGS =')) continue;
    const out = text.replace(BLOCK, '\n').replace(/\n+$/, '\n');
    if (out === text) { console.warn('patron distinto, revisar a mano: ' + file); continue; }
    if (out.includes('var FLAGS =')) console.warn('quedo un segundo bloque: ' + file);
    await writeFile(file, out);
    changed.push(file.split(path.sep).join('/'));
  }
}

console.log('limpiados: ' + changed.length);
if (!changed.length) process.exit(0);

const hashes = new Map();
for (const f of changed) hashes.set(f, createHash('sha256').update(await readFile(f)).digest('hex'));

let raw = null;
try { raw = await readFile('versioning.json', 'utf8'); } catch {}

let patched = 0;
if (raw) {
  const data = JSON.parse(raw);
  const visit = (node, prefix) => {
    if (!node || typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      const at = prefix ? prefix + '/' + key : key;
      if (value && typeof value === 'object') {
        if (typeof value.sha256 === 'string') {
          const hit = [...hashes.entries()].find(([f]) => f.replace(/\/index\.js$/, '') === at);
          if (hit) {
            value.sha256 = hit[1];
            patched++;
            if (BUMP) {
              const parts = String(value.version || '1.0.0').split('.');
              parts[parts.length - 1] = String(Number(parts[parts.length - 1] || 0) + 1);
              value.version = parts.join('.');
              if (value.versionCode !== undefined) value.versionCode = Number(value.versionCode || 0) + 1;
            }
          }
        }
        visit(value, at);
      }
    }
  };
  visit(data, '');
}

if (patched) {
  await writeFile('versioning.json', JSON.stringify(data, null, 2) + '\n');
  console.log('versioning.json: ' + patched + ' entrada(s) con hash nuevo y version subida');
} else {
  console.log('sin entradas que casen en versioning.json. Hashes a mano:');
  for (const [f, h] of hashes) console.log('  ' + h + '  ' + f);
}
