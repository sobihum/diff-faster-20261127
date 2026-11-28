// Generate N fresh sets with the kit generator (random 64-hex seeds),
// run this entry's main.ts on each, and compare every answer
// byte-for-byte with the generator's expected.json (the oracle).
// Usage: node tests/gen-fresh.mjs [N] [start-index]
// Writes sets under /tmp/diff-fresh/ and a summary JSON there.
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const REPO = '/home/hatch/workspace/diff-faster-20261127';
const BASE = '/tmp/diff-fresh';
const N = Number(process.argv[2] ?? 10);
const start = Number(process.argv[3] ?? 0);

const results = [];
for (let k = start; k < start + N; k++) {
  const dir = join(BASE, `set-${k}`);
  const inDir = join(dir, 'input');
  const outDir = join(dir, 'out');
  const mineDir = join(dir, 'mine');
  mkdirSync(inDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });
  mkdirSync(mineDir, { recursive: true });
  const seed = randomBytes(32).toString('hex');
  writeFileSync(join(inDir, 'seed.json'), JSON.stringify({ schema: 'agent-fun/instance-seed/v1', seed }));
  // Generate the set (draw.ts writes out/input/cases.json + out/reference/expected.json).
  const gen = spawnSync('node', ['draw.ts'], {
    cwd: join(KIT, 'program/generator'),
    env: { ...process.env, MAKEFUN_INPUT_DIR: inDir, MAKEFUN_OUTPUT_DIR: outDir },
    encoding: 'utf8',
  });
  if (gen.status !== 0) {
    console.log(`set ${k} seed ${seed}: GENERATOR FAILED\n${gen.stderr}`);
    results.push({ set: k, seed, ok: false, error: 'generator failed' });
    continue;
  }
  // Run this entry's driver on the generated input.
  const run = spawnSync('node', ['main.ts'], {
    cwd: REPO,
    env: { ...process.env, MAKEFUN_INPUT_DIR: join(outDir, 'input'), MAKEFUN_OUTPUT_DIR: mineDir },
    encoding: 'utf8',
  });
  if (run.status !== 0) {
    console.log(`set ${k} seed ${seed}: ENTRY FAILED\n${run.stderr}`);
    results.push({ set: k, seed, ok: false, error: 'entry failed' });
    continue;
  }
  const answers = JSON.parse(readFileSync(join(mineDir, 'answers.json'), 'utf8'));
  const expected = JSON.parse(readFileSync(join(outDir, 'reference', 'expected.json'), 'utf8'));
  let ok = answers.length === expected.cases.length;
  const bad = [];
  if (ok) {
    for (let i = 0; i < answers.length; i++) {
      if (answers[i] !== expected.cases[i].output) {
        ok = false;
        bad.push(expected.cases[i].id);
      }
    }
  }
  console.log(`set ${k} seed ${seed.slice(0, 12)}…: ${ok ? 'PASS 4/4' : 'FAIL ' + bad.join(',')}`);
  results.push({ set: k, seed, ok, bad });
  // Free the bulky per-set files when the set passed (a failure keeps its
  // data for debugging); /tmp is a small tmpfs.
  if (ok) {
    rmSync(join(outDir, 'input', 'cases.json'), { force: true });
    rmSync(join(outDir, 'reference', 'expected.json'), { force: true });
    rmSync(join(mineDir, 'answers.json'), { force: true });
  }
}
const passed = results.filter((r) => r.ok).length;
const cases = passed * 4;
console.log(`\n${passed}/${results.length} sets passed (${cases}/${results.length * 4} cases)`);
writeFileSync(join(BASE, 'fresh-summary.json'), JSON.stringify(results, null, 2));
process.exit(passed === results.length ? 0 : 1);
