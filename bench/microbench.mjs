// Micro-benchmarks of cost components (median of 5 runs each), Node 24
import { readFileSync } from 'node:fs';

const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const cases = JSON.parse(readFileSync(`${KIT}/practice/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${KIT}/practice/reference/expected.json`, 'utf8'));

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
function bench(name, fn, runs = 5) {
  const ts = [];
  for (let i = 0; i < runs; i++) {
    const t0 = process.hrtime.bigint();
    fn();
    const t1 = process.hrtime.bigint();
    ts.push(Number(t1 - t0) / 1e6);
  }
  console.log(`${name}: median ${median(ts).toFixed(2)} ms  runs=[${ts.map(t => t.toFixed(1)).join(', ')}]`);
  return median(ts);
}

function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

// (d) JSON.parse cases.json 8.2 MB
bench('JSON.parse cases.json (8.2 MB)', () => {
  JSON.parse(readFileSync(`${KIT}/practice/input/cases.json`, 'utf8'));
});

// (a) tokenize all 8 texts
let totalTok = 0;
for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const m = bench(`tokenize case ${cases[ci].id} (old+new)`, () => { tokenize(old); tokenize(nw); });
  totalTok += m;
}
console.log(`tokenize total/set: ${totalTok.toFixed(2)} ms`);

// (b) intern Map<string,number> over all lines old+new per case
let totalIntern = 0;
for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const m = bench(`intern case ${cases[ci].id}`, () => {
    const map = new Map();
    let id = 0;
    for (const l of tokenize(old)) if (!map.has(l)) map.set(l, id++);
    for (const l of tokenize(nw)) if (!map.has(l)) map.set(l, id++);
    return map.size;
  });
  totalIntern += m;
}
console.log(`intern total/set: ${totalIntern.toFixed(2)} ms`);

// (b2) intern with int arrays built (old ids + new ids) — the realistic anchor pipeline cost
let totalIntern2 = 0;
for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const m = bench(`intern+intarrays case ${cases[ci].id}`, () => {
    const map = new Map();
    let id = 0;
    const a = tokenize(old), b = tokenize(nw);
    const ai = new Int32Array(a.length), bi = new Int32Array(b.length);
    for (let i = 0; i < a.length; i++) { let v = map.get(a[i]); if (v === undefined) { v = id++; map.set(a[i], v); } ai[i] = v; }
    for (let i = 0; i < b.length; i++) { let v = map.get(b[i]); if (v === undefined) { v = id++; map.set(b[i], v); } bi[i] = v; }
    return id;
  });
  totalIntern2 += m;
}
console.log(`intern+intarrays total/set: ${totalIntern2.toFixed(2)} ms`);

// (c) patch build: array push + join for output ~expected size (~470-490 KB, ~10-15k lines each)
let totalPatch = 0;
for (let ci = 0; ci < cases.length; ci++) {
  const out = expected.cases[ci].output;
  const lines = out.split('\n');
  const m = bench(`patch build case ${cases[ci].id} (${lines.length} lines, ${(out.length / 1024).toFixed(0)} KB)`, () => {
    const arr = [];
    for (const l of lines) arr.push(l + '\n');
    return arr.join('');
  });
  totalPatch += m;
}
console.log(`patch build total/set: ${totalPatch.toFixed(2)} ms`);

// extra: count of unique-line anchors via counting pass (patience anchor prep)
let totalAnchor = 0;
for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const m = bench(`anchor prep (count+unique match) case ${cases[ci].id}`, () => {
    const a = tokenize(old), b = tokenize(nw);
    const map = new Map();
    let id = 0;
    const ai = new Int32Array(a.length), bi = new Int32Array(b.length);
    for (let i = 0; i < a.length; i++) { let v = map.get(a[i]); if (v === undefined) { v = id++; map.set(a[i], v); } ai[i] = v; }
    for (let i = 0; i < b.length; i++) { let v = map.get(b[i]); if (v === undefined) { v = id++; map.set(b[i], v); } bi[i] = v; }
    const cntA = new Int32Array(id), cntB = new Int32Array(id);
    for (let i = 0; i < ai.length; i++) cntA[ai[i]]++;
    for (let i = 0; i < bi.length; i++) cntB[bi[i]]++;
    // anchor pairs: unique in both
    let anchors = 0;
    const posB = new Int32Array(id).fill(-1);
    for (let i = 0; i < bi.length; i++) if (cntB[bi[i]] === 1) posB[bi[i]] = i;
    for (let i = 0; i < ai.length; i++) if (cntA[ai[i]] === 1 && posB[ai[i]] >= 0) anchors++;
    return anchors;
  });
  totalAnchor += m;
}
console.log(`anchor prep total/set: ${totalAnchor.toFixed(2)} ms`);

// extra: string equality cost — how long does a full scan comparing lines take (snake following)?
for (let ci = 0; ci < 1; ci++) {
  const { old, new: nw } = cases[ci].input;
  const a = tokenize(old), b = tokenize(nw);
  bench(`full line-compare scan case ${cases[ci].id} (27k compares)`, () => {
    let eq = 0;
    for (let i = 0; i < a.length; i++) if (a[i] === b[i]) eq++;
    return eq;
  });
}
