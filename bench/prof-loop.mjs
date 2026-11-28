import { readFileSync } from 'node:fs';
import { run } from '../solve.js';
const cases = JSON.parse(readFileSync('/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/practice/input/cases.json', 'utf8'));
for (let w = 0; w < 3; w++) for (const c of cases) run(c.input);
for (let i = 0; i < 40; i++) for (const c of cases) run(c.input);
console.log('done');
