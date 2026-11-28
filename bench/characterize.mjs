// Characterization of practice cases for diff-speed-01
import { readFileSync } from 'node:fs';

const cases = JSON.parse(readFileSync('/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/practice/input/cases.json', 'utf8'));
const expected = JSON.parse(readFileSync('/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/practice/reference/expected.json', 'utf8'));

function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

function commonPrefix(a, b) {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}
function commonSuffix(a, b, pre) {
  let i = 0;
  while (i < a.length - pre && i < b.length - pre && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
}

for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const exp = expected.cases[ci].output;
  const header = exp.split('\n')[0];
  const m = header.match(/old=(\d+) new=(\d+) hunks=(\d+) deleted=(\d+) inserted=(\d+)/);
  const oldLines = tokenize(old);
  const newLines = tokenize(nw);
  const pre = commonPrefix(oldLines, newLines);
  const suf = commonSuffix(oldLines, newLines, pre);
  // unique lines: appears exactly once in old AND exactly once in new (within the middle region? use whole text)
  const countOld = new Map(), countNew = new Map();
  for (const l of oldLines) countOld.set(l, (countOld.get(l) ?? 0) + 1);
  for (const l of newLines) countNew.set(l, (countNew.get(l) ?? 0) + 1);
  let uniqueBoth = 0, uniqueOld = 0, uniqueNew = 0;
  for (const [l, c] of countOld) if (c === 1) uniqueOld++;
  for (const [l, c] of countNew) if (c === 1) uniqueNew++;
  for (const [l, c] of countOld) if (c === 1 && countNew.get(l) === 1) uniqueBoth++;
  const midOld = oldLines.length - pre - suf, midNew = newLines.length - pre - suf;
  // unique lines within middle region only
  const midOldLines = oldLines.slice(pre, oldLines.length - suf);
  const midNewLines = newLines.slice(pre, newLines.length - suf);
  const cO = new Map(), cN = new Map();
  for (const l of midOldLines) cO.set(l, (cO.get(l) ?? 0) + 1);
  for (const l of midNewLines) cN.set(l, (cN.get(l) ?? 0) + 1);
  let midUnique = 0;
  for (const [l, c] of cO) if (c === 1 && cN.get(l) === 1) midUnique++;
  // distinct lines
  const distinctOld = countOld.size, distinctNew = countNew.size;
  // D from header
  const D = parseInt(m[4]) + parseInt(m[5]);
  console.log(`case ${cases[ci].id}: oldLines=${oldLines.length} newLines=${newLines.length} oldBytes=${Buffer.byteLength(old)} newBytes=${Buffer.byteLength(nw)}`);
  console.log(`  prefix=${pre} suffix=${suf} midOld=${midOld} midNew=${midNew}`);
  console.log(`  header: old=${m[1]} new=${m[2]} hunks=${m[3]} deleted=${m[4]} inserted=${m[5]} D=${D}`);
  console.log(`  unique(1x old & 1x new, whole): ${uniqueBoth} (${(100*uniqueBoth/oldLines.length).toFixed(1)}% of old lines)`);
  console.log(`  uniqueOld(1x)=${uniqueOld} uniqueNew(1x)=${uniqueNew} distinctOld=${distinctOld} distinctNew=${distinctNew}`);
  console.log(`  unique(1x/1x) inside middle region: ${midUnique} of ${midOld} mid-old lines (${(100*midUnique/Math.max(1,midOld)).toFixed(1)}%)`);
  console.log(`  expected output bytes=${Buffer.byteLength(exp)}`);
}
