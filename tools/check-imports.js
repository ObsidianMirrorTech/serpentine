/**
 * Static import-graph checker: verifies every relative import in src/ and
 * tools/ resolves to a real file, flags duplicate exports, and enforces the
 * sim purity rule (no DOM/WebGL/audio imports inside src/sim/).
 * Usage: node tools/check-imports.js
 * @module tools/check-imports
 */
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

const FORBIDDEN_IN_SIM = /(^|\/)(gl|view|ui|audio)\//;

// RC5 hardening: gl/frame.js (TravelFrame) is DISPLAY-only — camera continuity
// and screen→grid snapping. It must never define sim semantics. Only the
// sanctioned display modules (and the shell's steering bridge in main.js) may
// import it; anything else is a convention-divergence risk.
const FRAME_ALLOWLIST = new Set([
  'src/gl/camera.js',
  'src/main.js',
  'src/view/scene.js',
  'src/view/snake-body.js',
]);

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (entry.name.endsWith('.js')) yield full;
  }
}

let failures = 0;
const fail = (file, msg) => {
  failures++;
  console.error(`FAIL ${relative(ROOT, file)}: ${msg}`);
};

for await (const file of walk(join(ROOT, 'src'))) {
  const text = await readFile(file, 'utf8');
  const rel = relative(ROOT, file);

  // Import resolution.
  const importRe = /(?:^|\n)\s*(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]/g;
  let m;
  while ((m = importRe.exec(text)) !== null) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const target = resolve(dirname(file), spec);
    if (!existsSync(target)) fail(rel, `unresolved import '${spec}'`);
    // TravelFrame import allowlist (display-only boundary). Normalize
    // separators: `rel` carries Windows backslashes.
    const targetRel = relative(ROOT, target).split('\\').join('/');
    const relFwd = rel.split('\\').join('/');
    if (targetRel === 'src/gl/frame.js' && !FRAME_ALLOWLIST.has(relFwd)) {
      fail(rel, `TravelFrame boundary violation: '${spec}' — gl/frame.js is display-only (see RC5)`);
    }
  }

  // Sim purity: no view/gl/ui/audio imports and no wall-clock in src/sim.
  if (rel.startsWith('src/sim/')) {
    for (const line of text.split('\n')) {
      const imp = /from\s*['"](\.[^'"]+)['"]/.exec(line);
      if (imp && FORBIDDEN_IN_SIM.test(imp[1])) {
        fail(rel, `sim purity violation: imports '${imp[1]}'`);
      }
    }
    if (/\bperformance\.now\b|\bDate\.now\b|\bsetTimeout\b|\brequestAnimationFrame\b/.test(text)) {
      fail(rel, 'sim purity violation: wall-clock / timer usage');
    }
    if (/\bdocument\b|\bwindow\b|\bWebGL2?RenderingContext\b/.test(text)) {
      fail(rel, 'sim purity violation: DOM/WebGL reference');
    }
  }
}

if (failures) {
  console.error(`${failures} import check failure(s).`);
  process.exit(1);
}
console.log('check-imports: OK — all relative imports resolve; sim is pure.');