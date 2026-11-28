// Debug a mismatch: find a unique line mine keeps but the oracle drops,
// print its old/new neighbourhood and anchor status.
// Usage: node tests/debug-one.mjs <case-index> <line-substring>
import { readFileSync } from 'node:fs';
import { run } from '../solve.js';
import { diffPatch } from '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/program/generator/vendor/makefun-diff/index.js';

const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const cases = JSON.parse(readFileSync(`${KIT}/practice/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${KIT}/practice/reference/expected.json`, 'utf8'));

const ci = Number(process.argv[2]);
const needle = process.argv[3];
const input = cases[ci].input;
const mine = run(input);
const exp = expected.cases[ci].output;
console.log('lengths mine', mine.length, 'exp', exp.length);
let i = 0;
while (i < Math.min(mine.length, exp.length) && mine[i] === exp[i]) i++;
console.log('first diff at char', i);
console.log('--- mine context ---');
console.log(JSON.stringify(mine.slice(Math.max(0, i - 400), i + 400)));
console.log('--- exp context ---');
console.log(JSON.stringify(exp.slice(Math.max(0, i - 400), i + 400)));

// Tokenize and locate the needle line.
function tokenize(text) {
  const parts = text.split('\n');
  const L = [];
  for (let k = 0; k < parts.length - 1; k++) L.push(parts[k] + '\n');
  if (parts[parts.length - 1] !== '') L.push(parts[parts.length - 1]);
  return L;
}
const a = tokenize(input.old);
const b = tokenize(input.new);
const show = (arr, pos, label) => {
  console.log(`--- ${label} around line ${pos} ---`);
  for (let k = Math.max(0, pos - 6); k <= Math.min(arr.length - 1, pos + 6); k++) {
    console.log(`${k}: ${JSON.stringify(arr[k])}`);
  }
};
for (let k = 0; k < a.length; k++) {
  if (a[k].includes(needle)) {
    const cntA = a.filter((l) => l === a[k]).length;
    const cntB = b.filter((l) => l === a[k]).length;
    console.log(`old line ${k} ${JSON.stringify(a[k])} countOld=${cntA} countNew=${cntB}`);
    show(a, k, 'OLD');
    const j = b.indexOf(a[k]);
    if (j >= 0) show(b, j, 'NEW');
    else console.log('(not present in new)');
  }
}
