// Registry generator: scans src/defs/<entity>/ folders (one entity per
// folder), validates consistency, and regenerates src/defs/index.js —
// including the ITEM_ART / ARCH_COLORS tables assembled from each entity's
// own art.js. Zero-touch automation: drop a new <entity>/def.js (+ optional
// <entity>/art.js) into src/defs/ and re-run this script.
//
// Validation rules:
//   - every folder exports `def` from def.js with id/name/category/order/blurb
//   - folder name matches def.id; ids unique
//   - category is one of the known categories
//   - def.art != null  ⇔  the folder has art.js exporting `itemArt`
//   - def.art == null  ⇒  a custom draw() exists; art.js may export
//     `archColor` (architecture color) instead
//   - art.js exports exactly one of itemArt / archColor
//   - art kinds claimed by defs are unique (no two entities share a kind)
//   - stats(), when present, is a callable that returns a string
//   - declared model files (future 3D assets) exist in the entity folder
//   - no stray hand-written .js at the defs/ root besides index.js
//
// Usage: node tools/gen-registry.mjs
import { readdirSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFS_DIR = path.join(ROOT, 'src', 'defs');
const OUT = path.join(DEFS_DIR, 'index.js');

const CATEGORIES = [
  { id: 'pickups', label: 'PICKUPS' },
  { id: 'progression', label: 'PROGRESSION' },
  { id: 'hazards', label: 'HAZARDS' },
  { id: 'gear', label: 'GEAR & YOU' },
];

const failures = [];
const fail = (msg) => { failures.push(msg); console.error('FAIL:', msg); };

// --- Discovery: entity folders, plus a stray-file guard ----------------------
const entries = readdirSync(DEFS_DIR, { withFileTypes: true });
const dirs = entries
  .filter((e) => e.isDirectory() && !e.name.startsWith('_'))
  .map((e) => e.name)
  .sort();
const stray = entries
  .filter((e) => e.isFile() && e.name.endsWith('.js') && !e.name.startsWith('_') && e.name !== 'index.js')
  .map((e) => e.name);
for (const name of stray) fail(`stray hand-written file src/defs/${name} — entities live in folders (<entity>/def.js)`);

if (dirs.length === 0) fail('no entity folders found in src/defs/');

// --- Import + validate each entity -------------------------------------------
const defs = [];
const itemArts = [];   // { kind, entity, alias }
const archColors = []; // { entity, alias }

for (const name of dirs) {
  const defPath = path.join(DEFS_DIR, name, 'def.js');
  if (!existsSync(defPath)) { fail(`src/defs/${name}/ has no def.js`); continue; }
  const mod = await import(pathToFileURL(defPath).href);
  const d = mod.def;
  const at = `src/defs/${name}/def.js`;
  if (!d || typeof d !== 'object') { fail(`${at}: missing \`def\` export`); continue; }
  if (d.id !== name) fail(`${at}: id "${d.id}" does not match folder name "${name}"`);
  if (typeof d.name !== 'string' || !d.name) fail(`${at}: missing name`);
  if (!CATEGORIES.some((c) => c.id === d.category)) fail(`${at}: unknown category "${d.category}"`);
  if (!Number.isInteger(d.order)) fail(`${at}: order must be an integer`);
  if (typeof d.blurb !== 'string' || !d.blurb) fail(`${at}: missing blurb`);
  if (d.art != null && typeof d.art !== 'string') fail(`${at}: art must be a string or null`);
  if (d.art == null && typeof d.draw !== 'function') fail(`${at}: needs art kind or custom draw()`);
  if (d.art != null && typeof d.draw !== 'undefined') fail(`${at}: art and draw are mutually exclusive`);
  if (typeof d.stats !== 'undefined') {
    if (typeof d.stats !== 'function') fail(`${at}: stats must be a function`);
    else {
      try {
        const s = d.stats();
        if (typeof s !== 'string' || !s) fail(`${at}: stats() must return a non-empty string`);
      } catch (err) { fail(`${at}: stats() threw: ${err.message}`); }
    }
  }
  // Future 3D asset files: a declared model must exist in the entity folder.
  if (typeof d.model !== 'undefined') {
    if (typeof d.model !== 'string' || !existsSync(path.join(DEFS_DIR, name, d.model))) {
      fail(`${at}: declared model "${d.model}" not found in src/defs/${name}/`);
    }
  }

  // --- art.js (optional): exactly one of itemArt / archColor -----------------
  const artPath = path.join(DEFS_DIR, name, 'art.js');
  const alias = (s) => `${s}_${d.id.replace(/-/g, '_')}`;
  if (existsSync(artPath)) {
    const art = await import(pathToFileURL(artPath).href);
    const hasItem = 'itemArt' in art;
    const hasArch = 'archColor' in art;
    if (hasItem && hasArch) fail(`src/defs/${name}/art.js: export exactly one of itemArt / archColor`);
    else if (d.art != null) {
      if (!hasItem) fail(`src/defs/${name}/art.js: def.art "${d.art}" requires an \`itemArt\` export`);
      else itemArts.push({ kind: d.art, entity: name, alias: alias('itemArt') });
    } else {
      if (hasItem) fail(`src/defs/${name}/art.js: exports itemArt but def.art is null`);
      if (hasArch) archColors.push({ entity: name, alias: alias('archColor') });
    }
  } else if (d.art != null) {
    fail(`src/defs/${name}/ has no art.js but def.art "${d.art}" needs one`);
  }

  defs.push({ name, def: d });
}

// Unique ids.
const seen = new Set();
for (const { name, def: d } of defs) {
  if (seen.has(d.id)) fail(`src/defs/${name}/def.js: duplicate id "${d.id}"`);
  seen.add(d.id);
}

// Art kinds claimed by defs must be unique (no two entities share a kind).
const seenKinds = new Set();
for (const { kind, entity } of itemArts) {
  if (seenKinds.has(kind)) fail(`art kind "${kind}" claimed by multiple entities (last: ${entity})`);
  seenKinds.add(kind);
}

if (failures.length > 0) {
  console.error(`${failures.length} validation failure(s); index.js NOT written.`);
  process.exit(1);
}

// Stable ordering: category order, then `order`, then id.
const catRank = Object.fromEntries(CATEGORIES.map((c, i) => [c.id, i]));
defs.sort((a, b) =>
  catRank[a.def.category] - catRank[b.def.category] ||
  a.def.order - b.def.order ||
  (a.def.id < b.def.id ? -1 : 1));

const lines = [
  '// AUTO-GENERATED by tools/gen-registry.mjs — do not edit by hand.',
  '// One entity per folder in src/defs/; re-run the generator after adding folders.',
  '',
];
for (const { name, def: d } of defs) {
  lines.push(`import { def as def_${d.id.replace(/-/g, '_')} } from './${name}/def.js';`);
}
const hasArtImports = itemArts.length > 0 || archColors.length > 0;
if (hasArtImports) lines.push('');
for (const { entity, alias } of itemArts) {
  lines.push(`import { itemArt as ${alias} } from './${entity}/art.js';`);
}
for (const { entity, alias } of archColors) {
  lines.push(`import { archColor as ${alias} } from './${entity}/art.js';`);
}
lines.push('');
lines.push('export const ENTITY_DEFS = [');
for (const { def: d } of defs) {
  lines.push(`  def_${d.id.replace(/-/g, '_')},`);
}
lines.push('];');
lines.push('');
lines.push('/** @type {Object<string, ItemArt>} — assembled from src/defs/<entity>/art.js */');
lines.push('export const ITEM_ART = {');
for (const { kind, alias } of itemArts) {
  lines.push(`  ${JSON.stringify(kind)}: ${alias},`);
}
lines.push('};');
lines.push('');
lines.push('/** Interior architecture colors — assembled from src/defs/<entity>/art.js */');
lines.push('export const ARCH_COLORS = {');
for (const { entity, alias } of archColors) {
  lines.push(`  ${JSON.stringify(entity)}: ${alias},`);
}
lines.push('};');
lines.push('');
lines.push(`export const ENCY_CATEGORIES = ${JSON.stringify(CATEGORIES.map((c) => ({ id: c.id, label: c.label })), null, 2)};`);
lines.push('');

writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log(`wrote src/defs/index.js — ${defs.length} entities across ${CATEGORIES.length} categories, ${itemArts.length} item-art kinds, ${archColors.length} arch colors`);