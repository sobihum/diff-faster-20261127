// Find the first differing hunk between my output and the expected one.
// Usage: node tests/debug-hunk.mjs <set-dir> <case-id>
import { readFileSync } from 'node:fs';
import { run } from '../solve.js';

const dir = process.argv[2];
const caseId = process.argv[3];
const cases = JSON.parse(readFileSync(`${dir}/out/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${dir}/out/reference/expected.json`, 'utf8'));
const idx = cases.findIndex((c) => c.id === caseId);
const input = cases[idx].input;
const mine = run(input);
const exp = expected.cases[idx].output;

const splitHunks = (s) => {
  const lines = s.split('\n');
  const head = lines[0];
  const hunks = [];
  let cur = null;
  for (let k = 1; k < lines.length; k++) {
    const L = lines[k];
    if (L.startsWith('@ ')) {
      if (cur) hunks.push(cur);
      cur = [L];
    } else if (cur) cur.push(L);
  }
  if (cur) hunks.push(cur);
  return { head, hunks };
};
const A = splitHunks(mine);
const B = splitHunks(exp);
console.log('mine head:', A.head);
console.log('exp  head:', B.head);
console.log('hunk counts:', A.hunks.length, B.hunks.length);
let n = 0;
for (let h = 0; h < Math.max(A.hunks.length, B.hunks.length); h++) {
  const a = A.hunks[h] ? A.hunks[h].join('\n') : '<missing>';
  const b = B.hunks[h] ? B.hunks[h].join('\n') : '<missing>';
  if (a !== b) {
    console.log(`\n=== first differing hunk #${h} ===`);
    console.log('--- mine ---');
    console.log(a);
    console.log('--- exp ---');
    console.log(b);
    n++;
    if (n >= 3) break;
  }
}
