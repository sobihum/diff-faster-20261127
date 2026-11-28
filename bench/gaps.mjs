// Anchor analysis: unique-line anchors + LIS, gap sizes between consecutive anchors.
// Proxy for Myers cost: sum over gaps of (gapOld+gapNew)^2 vs full (N+M)^2 (Myers is O(D^2), D~gap edits).
import { readFileSync } from 'node:fs';
const KIT = '/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit';
const cases = JSON.parse(readFileSync(`${KIT}/practice/input/cases.json`, 'utf8'));
const expected = JSON.parse(readFileSync(`${KIT}/practice/reference/expected.json`, 'utf8'));
function tokenize(text) {
  const parts = text.split('\n'); const lines = []; const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}
for (let ci = 0; ci < cases.length; ci++) {
  const { old, new: nw } = cases[ci].input;
  const a = tokenize(old), b = tokenize(nw);
  const map = new Map(); let id = 0;
  const ai = new Int32Array(a.length), bi = new Int32Array(b.length);
  for (let i = 0; i < a.length; i++) { let v = map.get(a[i]); if (v === undefined) { v = id++; map.set(a[i], v); } ai[i] = v; }
  for (let i = 0; i < b.length; i++) { let v = map.get(b[i]); if (v === undefined) { v = id++; map.set(b[i], v); } bi[i] = v; }
  const cntA = new Int32Array(id), cntB = new Int32Array(id);
  for (let i = 0; i < ai.length; i++) cntA[ai[i]]++;
  for (let i = 0; i < bi.length; i++) cntB[bi[i]]++;
  const posB = new Int32Array(id).fill(-1);
  for (let i = 0; i < bi.length; i++) if (cntB[bi[i]] === 1) posB[bi[i]] = i;
  // anchor candidates in old order: (i, posB[ai[i]]) where unique in both
  const cand = [];
  for (let i = 0; i < ai.length; i++) if (cntA[ai[i]] === 1 && posB[ai[i]] >= 0) cand.push([i, posB[ai[i]]]);
  // LIS on j (patience, strictly increasing)
  const tails = [], prev = new Int32Array(cand.length).fill(-1), tailIdx = [];
  for (let k = 0; k < cand.length; k++) {
    const j = cand[k][1];
    let lo = 0, hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < j) lo = mid + 1; else hi = mid; }
    if (lo === tails.length) { tails.push(j); tailIdx.push(k); }
    else { tails[lo] = j; tailIdx[lo] = k; }
    prev[k] = lo > 0 ? tailIdx[lo - 1] : -1;
  }
  // reconstruct LIS
  const lis = [];
  let k = tailIdx[tailIdx.length - 1];
  while (k !== -1) { lis.push(cand[k]); k = prev[k]; }
  lis.reverse();
  // gaps between consecutive anchors (plus head/tail gaps)
  const gaps = [];
  let pi = -1, pj = -1;
  for (const [i, j] of [...lis, [a.length, b.length]]) {
    gaps.push([i - pi - 1, j - pj - 1]);
    pi = i; pj = j;
  }
  let sumSq = 0, maxGap = 0, maxSq = 0, nGapEdit = 0;
  for (const [go, gn] of gaps) {
    const s = go + gn; sumSq += s * s;
    if (s > maxGap) maxGap = s;
    if (s * s > maxSq) maxSq = s * s;
    nGapEdit += Math.abs(go - gn) + Math.min(go, gn); // upper bound edits in gap if no common lines
  }
  const D = parseInt(expected.cases[ci].output.match(/deleted=(\d+)/)[1]) + parseInt(expected.cases[ci].output.match(/inserted=(\d+)/)[1]);
  const fullSq = (a.length + b.length) * (a.length + b.length);
  console.log(`case ${cases[ci].id}: anchors LIS=${lis.length} (of ${cand.length} unique pairs), gaps=${gaps.length}`);
  console.log(`  max gap (old+new lines)=${maxGap}, sum (go+gn)^2 over gaps=${sumSq.toLocaleString()} vs full (N+M)^2=${fullSq.toLocaleString()} -> ratio ${(sumSq / fullSq).toExponential(2)}`);
  console.log(`  full Myers D=${D}, D^2=${(D * D).toLocaleString()}; gap-edit upper bound sum=${nGapEdit}`);
  // distribution: gaps with go+gn > 20
  const big = gaps.filter(([go, gn]) => go + gn > 20).length;
  const big2 = gaps.filter(([go, gn]) => go + gn > 100).length;
  console.log(`  gaps >20 lines: ${big}, gaps >100 lines: ${big2}`);
}
