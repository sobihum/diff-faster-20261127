// Where does baseline CPU go? tokenize vs Myers(editRuns) vs patch build, per case.
// Uses vendor index.js directly; editRuns is internal, so Myers = diffPatch - tokenize - patchJoin(est).
import { readFileSync } from 'node:fs';
import { diffPatch, tokenize } from '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/baselines/makefun-diff/vendor/makefun-diff/index.js';

const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const cases = JSON.parse(readFileSync(`${KIT}/practice/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${KIT}/practice/reference/expected.json`, 'utf8'));

function cpuMs() { const u = process.cpuUsage(); return (u.user + u.system) / 1000; }
function med(a){const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];}

for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  // warmup once
  diffPatch(cases[ci].input);
  const tok = [], full = [];
  for (let r = 0; r < 5; r++) {
    let t0 = cpuMs(); tokenize(old); tokenize(nw); tok.push(cpuMs() - t0);
    t0 = cpuMs(); const out = diffPatch(cases[ci].input); full.push(cpuMs() - t0);
    if (r === 0 && out !== expected.cases[ci].output) console.log(`  !! MISMATCH case ${cases[ci].id}`);
  }
  const tTok = med(tok), tFull = med(full);
  console.log(`case ${cases[ci].id}: tokenize=${tTok.toFixed(0)} ms  diffPatch total=${tFull.toFixed(0)} ms  Myers+patch ~= ${(tFull - tTok).toFixed(0)} ms  (patch join ~2 ms, so Myers ~${(tFull - tTok - 2).toFixed(0)} ms, ${(100*(tFull-tTok)/tFull).toFixed(0)}% of total)`);
}
