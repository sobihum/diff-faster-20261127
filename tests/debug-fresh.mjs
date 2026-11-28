// Debug a fresh-set mismatch: first diff + local old/new structure.
// Usage: node tests/debug-fresh.mjs <set-dir> <case-id> [needle]
import { readFileSync } from 'node:fs';
import { run } from '../solve.js';

const dir = process.argv[2];
const caseId = process.argv[3];
const needle = process.argv[4];

const cases = JSON.parse(readFileSync(`${dir}/out/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${dir}/out/reference/expected.json`, 'utf8'));
const idx = cases.findIndex((c) => c.id === caseId);
const input = cases[idx].input;
const mine = run(input);
const exp = expected.cases[idx].output;
console.log('lengths mine', mine.length, 'exp', exp.length);
let i = 0;
while (i < Math.min(mine.length, exp.length) && mine[i] === exp[i]) i++;
console.log('first diff at char', i);
console.log('--- mine ---');
console.log(JSON.stringify(mine.slice(Math.max(0, i - 500), i + 500)));
console.log('--- exp ---');
console.log(JSON.stringify(exp.slice(Math.max(0, i - 500), i + 500)));

function tokenize(text) {
  const parts = text.split('\n');
  const L = [];
  for (let k = 0; k < parts.length - 1; k++) L.push(parts[k] + '\n');
  if (parts[parts.length - 1] !== '') L.push(parts[parts.length - 1]);
  return L;
}
const a = tokenize(input.old);
const b = tokenize(input.new);
if (needle) {
  for (let k = 0; k < a.length; k++) {
    if (a[k].includes(needle)) {
      console.log(`old line ${k} ${JSON.stringify(a[k])} countOld=${a.filter((l) => l === a[k]).length} countNew=${b.filter((l) => l === a[k]).length}`);
      for (let t = Math.max(0, k - 8); t <= Math.min(a.length - 1, k + 8); t++) console.log(`  old ${t}: ${JSON.stringify(a[t])}`);
      const j = b.indexOf(a[k]);
      if (j >= 0) for (let t = Math.max(0, j - 8); t <= Math.min(b.length - 1, j + 8); t++) console.log(`  new ${t}: ${JSON.stringify(b[t])}`);
      break;
    }
  }
}
