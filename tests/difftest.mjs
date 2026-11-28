// Differential test: my run() vs the vendor oracle (makefun-diff 1.0.0),
// in-process, on the practice set plus hand-built edge cases.
// Usage: node tests/difftest.mjs [practice-cases.json] [practice-expected.json]
import { readFileSync } from 'node:fs';
import { run } from '../solve.js';
import { diffPatch } from '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/program/generator/vendor/makefun-diff/index.js';

const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const casesPath = process.argv[2] ?? `${KIT}/practice/input/cases.json`;
const expectedPath = process.argv[3] ?? `${KIT}/practice/reference/expected.json`;

let pass = 0;
let fail = 0;
const failures = [];

function check(name, input, expected) {
  let mine;
  let threw = null;
  try {
    mine = run(input);
  } catch (e) {
    threw = e;
  }
  const ok = threw === null && mine === expected;
  if (ok) pass++;
  else {
    fail++;
    failures.push(name);
    console.log(`FAIL ${name}${threw ? ' threw: ' + threw.message : ''}`);
    if (!threw) {
      console.log(`  mine len ${mine.length}, expected len ${expected.length}`);
      let i = 0;
      while (i < Math.min(mine.length, expected.length) && mine[i] === expected[i]) i++;
      console.log(`  first diff at ${i}: mine ${JSON.stringify(mine.slice(i, i + 120))} vs exp ${JSON.stringify(expected.slice(i, i + 120))}`);
    }
  }
}

// Practice set against expected.json.
const cases = JSON.parse(readFileSync(casesPath, 'utf8'));
const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
for (let i = 0; i < cases.length; i++) {
  check(`practice ${cases[i].id}`, cases[i].input, expected.cases[i].output);
}

// Hand-built edge cases (oracle computed live).
const edge = [
  ['identical', { old: 'a\nb\nc\n', new: 'a\nb\nc\n' }],
  ['empty-both', { old: '', new: '' }],
  ['empty-old', { old: '', new: 'x\ny\n' }],
  ['empty-new', { old: 'x\ny\n', new: '' }],
  ['one-line', { old: 'hello\n', new: 'world\n' }],
  ['one-line-same', { old: 'hello\n', new: 'hello\n' }],
  ['only-newline', { old: '\n', new: '\n\n' }],
  ['only-newline-2', { old: '\n\n', new: '\n' }],
  ['crlf-pure', { old: 'a\r\nb\r\nc\r\n', new: 'a\r\nX\r\nc\r\n' }],
  ['crlf-mixed', { old: 'a\r\nb\nc\r\n', new: 'a\nb\r\nc\n' }],
  ['no-trailing-old', { old: 'a\nb', new: 'a\nb\n' }],
  ['no-trailing-new', { old: 'a\nb\n', new: 'a\nb' }],
  ['no-trailing-both', { old: 'a\nb', new: 'a\nc' }],
  ['all-same-grow', { old: 'x\n'.repeat(50), new: 'x\n'.repeat(53) }],
  ['all-same-shrink', { old: 'x\n'.repeat(53), new: 'x\n'.repeat(50) }],
  ['all-same-swap', { old: 'a\nb\na\nb\n', new: 'b\na\nb\na\n' }],
  ['swap-unique', { old: 'P\na\nb\nQ\n', new: 'P\nb\na\nQ\n' }],
  ['swap-unique-2', { old: 'a\nb\nc\nd\n', new: 'b\na\nd\nc\n' }],
  ['double-line', { old: 'a\nb\nc\n', new: 'a\nb\nb\nc\n' }],
  ['double-repeated', { old: '}\n}\n', new: '}\n}\n}\n' }],
  ['repeated-run-grow', { old: 'u1\n\n}\n\n}\n\nu2\n', new: 'u1\n\n}\n\n}\n\n}\n\nu2\n' }],
  ['repeated-run-shrink', { old: 'u1\n\n}\n\n}\n\n}\n\nu2\n', new: 'u1\n\n}\n\nu2\n' }],
  ['move-block', { old: 'A1\nA2\nB1\nB2\nB3\nC1\nC2\nC3\nC4\nC5\n', new: 'A1\nA2\nC1\nC2\nC3\nC4\nC5\nB1\nB2\nB3\n' }],
  ['move-block-up', { old: 'A1\nA2\nC1\nC2\nC3\nC4\nC5\nB1\nB2\nB3\n', new: 'A1\nA2\nB1\nB2\nB3\nC1\nC2\nC3\nC4\nC5\n' }],
  ['move-block-repeated', { old: 'A1\n}\nB1\n}\nC1\n}\n}\n}\n', new: 'A1\n}\nC1\n}\n}\n}\nB1\n}\n' }],
  ['replace-many', { old: 'l1\nl2\nl3\nl4\nl5\n', new: 'x1\nx2\nl3\ny4\ny5\n' }],
  ['insert-at-start', { old: 'a\nb\n', new: 'z\ny\na\nb\n' }],
  ['delete-at-end', { old: 'a\nb\nc\nd\n', new: 'a\n' }],
  ['bare-last-empty-guard', { old: 'a\n', new: 'a' }],
  ['single-char', { old: 'x', new: 'y' }],
  ['single-char-same', { old: 'x', new: 'x' }],
  ['cr-only', { old: 'a\rb\n', new: 'a\rc\n' }],
  ['blank-lines', { old: '\n\n\na\n\n\n', new: '\n\na\n\n' }],
  ['long-repeated-interleave', { old: ('}\n'.repeat(20) + 'u\n' + '}\n'.repeat(20)), new: ('}\n'.repeat(20) + 'u\n' + '}\n'.repeat(21)) }],
  ['unique-far-move', { old: 'u1\n' + '}\n'.repeat(30) + 'tail\n', new: '}\n'.repeat(30) + 'u1\ntail\n' }],
];
for (const [name, input] of edge) check(`edge ${name}`, input, diffPatch(input));

console.log(`\n${pass} passed, ${fail} failed${failures.length ? ': ' + failures.join(', ') : ''}`);
process.exit(fail === 0 ? 0 : 1);
