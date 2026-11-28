// solve.js — a fast, exact replacement for makefun-diff 1.0.0's diffPatch.
//
// Written from the makefun-diff rule as stated in the vendor's own spec
// comment (lines, Myers's greedy search with the deletion-preferred
// tie-break, patch with CONTEXT=3 hunks, '%' after a bare final line).
// No vendor code and no v1 code is copied here.
//
// Design (byte-level, single pass):
//  * Both texts become Buffers; lines are [start, end) byte ranges found
//    with one indexOf(0x0A) scan each — no line is ever materialised as
//    a string.
//  * Each distinct middle line gets an integer id from a flat
//    open-addressing Int32Array table keyed by a word-at-a-time FNV-1a
//    hash, with a byte-compare on every probe (the hash is never trusted
//    alone). All later stages work on integer ids.
//  * Lines occurring exactly once in each middle text are anchors; their
//    longest increasing subsequence (lexicographically smallest by old
//    position among the longest) is the anchor chain.
//  * Every anchor is verified by an exact Myers search of the region
//    spanning its neighbouring anchors (anchors joined by empty gaps
//    are verified together against the region spanning their whole
//    run); an anchor the search does not keep is dropped (a unique line
//    trading places with a repeated line is not always on the
//    reference's path).
//  * Between consecutive anchors each gap is solved by an exact Myers
//    search with the reference's tie-break — except where an anchor
//    outside the chain crosses the chain (a moved block): such a
//    contested interval is re-solved whole, over all its lines, by one
//    exact search, and the whole solution replaces the chain's gap
//    solution only when it is strictly shorter (on a tie the small
//    gap search is the faithful one).
//  * The patch is built into one pre-sized Buffer and turned into a
//    string once.
//
// Everything is deterministic: no randomness, no clock, no I/O, no state
// shared between cases. Pure JavaScript, no dependencies.

const CONTEXT = 3;
const KEEP = 0;
const DEL = 1;
const INS = 2;

// Guards from the v1 design: a verification region or a contested
// interval larger than this is left to the chain (the anchor is kept).
const VERIFY_MAX_LINES = 4000;
const CONTEST_MAX_LINES = 6000;

// ---------------------------------------------------------------- lines

// Line starts of a buffer: one indexOf(0x0A) scan. Line i is
// [starts[i], starts[i+1]) — or [starts[i], buf.length) for the last.
// The empty text has no lines; "\n" has one, an empty line.
function scanLines(buf) {
  const starts = [];
  let pos = 0;
  for (;;) {
    const nl = buf.indexOf(10, pos);
    if (nl === -1) break;
    starts.push(pos);
    pos = nl + 1;
  }
  if (pos < buf.length) starts.push(pos);
  return Int32Array.from(starts);
}

function lineEnd(starts, i, bufLen) {
  return i + 1 < starts.length ? starts[i + 1] : bufLen;
}

// Byte equality of two lines (aBuf line i vs bBuf line j).
function lineBytesEqual(aBuf, aStarts, i, bBuf, bStarts, j) {
  const aS = aStarts[i];
  const aE = lineEnd(aStarts, i, aBuf.length);
  const bS = bStarts[j];
  const bE = lineEnd(bStarts, j, bBuf.length);
  if (aE - aS !== bE - bS) return false;
  return aBuf.compare(bBuf, bS, bE, aS, aE) === 0;
}

// FNV-1a 32-bit, word-at-a-time (four bytes per multiply).
function lineHash(buf, s, e) {
  let h = 2166136261;
  let i = s;
  for (; i + 4 <= e; i += 4) {
    h ^= buf[i] | (buf[i + 1] << 8) | (buf[i + 2] << 16) | (buf[i + 3] << 24);
    h = Math.imul(h, 16777619);
  }
  for (; i < e; i++) {
    h ^= buf[i];
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- table

// Flat open-addressing table: slots hold id+1 (0 = empty). Per-id data
// (hash, which buffer, byte range) lets a probe byte-compare on collision.
function makeTable(nSlots, maxIds) {
  return {
    slots: new Int32Array(nSlots),
    mask: nSlots - 1,
    idHash: new Uint32Array(maxIds),
    idBuf: new Uint8Array(maxIds),
    idStart: new Int32Array(maxIds),
    idEnd: new Int32Array(maxIds),
    nextId: 0,
  };
}

function tableIntern(t, bufs, bufIdx, buf, s, e) {
  const h = lineHash(buf, s, e);
  const slots = t.slots;
  const mask = t.mask;
  let idx = h & mask;
  for (;;) {
    const slot = slots[idx];
    if (slot === 0) {
      const id = t.nextId++;
      slots[idx] = id + 1;
      t.idHash[id] = h;
      t.idBuf[id] = bufIdx;
      t.idStart[id] = s;
      t.idEnd[id] = e;
      return id;
    }
    const id = slot - 1;
    if (t.idHash[id] === h) {
      const sb = bufs[t.idBuf[id]];
      const ss = t.idStart[id];
      const se = t.idEnd[id];
      if (se - ss === e - s && sb.compare(buf, s, e, ss, se) === 0) return id;
    }
    idx = (idx + 1) & mask;
  }
}

// ---------------------------------------------------------------- Myers
//
// Exact Myers search of oldIds[o0..o1) into newIds[p0..p1) with the
// reference's rule: for d = 0, 1, ... and k = -d..d step 2, the furthest
// point on k is one old line past the (d-1)-point on k-1 (a deletion) or
// one new line past the (d-1)-point on k+1 (an insertion), whichever lies
// further into the old text, the deletion on ties; no edge pruning;
// snake-follow every equal run; the first path to reach both ends wins.
// Runs are appended (merged) to tmpKind/tmpCount; consume them before
// the next myersRuns call.

// V snapshots and move kinds, flat, row d at offset d*d (row d has
// 2d+1 entries: sum_{i<d}(2i+1) = d*d). Reused across calls.
let vScratch = new Int32Array(1 << 14);
let kScratch = new Uint8Array(1 << 14);

function ensureMyersScratch(need) {
  if (vScratch.length < need) {
    let n = vScratch.length;
    while (n < need) n *= 2;
    const nv = new Int32Array(n);
    nv.set(vScratch);
    vScratch = nv;
    const nk = new Uint8Array(n);
    nk.set(kScratch);
    kScratch = nk;
  }
}

const tmpKind = [];
const tmpCount = [];
// Segments collected while walking a path backwards (module scratch).
const segKind = [];
const segCount = [];

function pushRun(kind, count) {
  if (count <= 0) return;
  const n = tmpKind.length;
  if (n > 0 && tmpKind[n - 1] === kind) tmpCount[n - 1] += count;
  else {
    tmpKind.push(kind);
    tmpCount.push(count);
  }
}

function myersRuns(oldIds, o0, o1, newIds, p0, p1) {
  tmpKind.length = 0;
  tmpCount.length = 0;
  // No prefix/suffix trim here: the reference trims once, at the whole
  // text level. Trimming inside a gap would force the trailing equal
  // lines to be the kept ones, while the reference's global search keeps
  // the leading ones — the same lines, a different patch. The raw greedy
  // search below decides by its own snake-following, as the reference
  // does globally.
  if (o0 === o1) {
    if (p0 < p1) pushRun(INS, p1 - p0);
    return;
  }
  if (p0 === p1) {
    pushRun(DEL, o1 - o0);
    return;
  }
  myersCore(oldIds, o0, o1, newIds, p0, p1);
}

// The greedy search on two non-empty slices (raw: no trim inside).
// x = old lines consumed, y = x - k = new lines consumed; V rows hold x.
function myersCore(oldIds, o0, o1, newIds, p0, p1) {
  const N = o1 - o0;
  const M = p1 - p0;
  ensureMyersScratch(1);
  vScratch.fill(-1, 0, 1);
  let x = 0;
  while (x < N && x < M && oldIds[o0 + x] === newIds[p0 + x]) x++;
  vScratch[0] = x;
  if (x >= N && x >= M) {
    pushRun(KEEP, x);
    return;
  }
  let D = -1;
  let K = 0;
  for (let d = 1; ; d++) {
    ensureMyersScratch((d + 1) * (d + 1));
    const base = d * d;
    const prev = (d - 1) * (d - 1);
    vScratch.fill(-1, base, base + 2 * d + 1);
    let done = false;
    for (let k = -d; k <= d; k += 2) {
      const j = k + d;
      // Deletion candidate: (d-1)-point on k-1, one old line further.
      // Insertion candidate: (d-1)-point on k+1, one new line further.
      let byDel = -2;
      let byIns = -2;
      let xDel = -1;
      let xIns = -1;
      if (k > -d) {
        const xv = vScratch[prev + j - 2];
        if (xv >= 0 && xv < N) {
          byDel = xv;
          xDel = xv;
        }
      }
      if (k < d) {
        const xv = vScratch[prev + j];
        if (xv >= 0 && xv - 1 - k < M) {
          byIns = xv - 1;
          xIns = xv;
        }
      }
      if (byDel === -2 && byIns === -2) continue;
      let nx;
      let kind;
      if (byDel >= byIns) {
        nx = xDel + 1;
        kind = 0; // deletion
      } else {
        nx = xIns;
        kind = 1; // insertion
      }
      let ny = nx - k;
      while (nx < N && ny < M && oldIds[o0 + nx] === newIds[p0 + ny]) {
        nx++;
        ny++;
      }
      vScratch[base + j] = nx;
      kScratch[base + j] = kind;
      if (nx >= N && ny >= M) {
        D = d;
        K = k;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  // Walk the winning path back from (D, K), collecting its runs reversed.
  segKind.length = 0;
  segCount.length = 0;
  let d = D;
  let k = K;
  let cx = vScratch[D * D + (K + D)];
  while (d > 0) {
    const base = d * d;
    const prev = (d - 1) * (d - 1);
    const j = k + d;
    const kind = kScratch[base + j];
    const kPrev = kind === 0 ? k - 1 : k + 1;
    const xPrev = vScratch[prev + (kPrev + d - 1)];
    const xAfter = kind === 0 ? xPrev + 1 : xPrev;
    const snake = cx - xAfter;
    if (snake > 0) {
      segKind.push(KEEP);
      segCount.push(snake);
    }
    segKind.push(kind === 0 ? DEL : INS);
    segCount.push(1);
    cx = xPrev;
    k = kPrev;
    d--;
  }
  if (cx > 0) {
    segKind.push(KEEP);
    segCount.push(cx);
  }
  for (let i = segKind.length - 1; i >= 0; i--) pushRun(segKind[i], segCount[i]);
}

// ---------------------------------------------------------------- LIS

// Longest increasing subsequence of candNew (candidates in old order),
// lexicographically smallest by old position among the longest.
// Returns { old, new, len } (Int32Arrays of length len).
function lisChain(candOld, candNew, U, mMid) {
  if (U === 0) return { old: new Int32Array(0), new: new Int32Array(0), len: 0 };
  // Ranks of the distinct new positions.
  const sorted = Int32Array.from(candNew.subarray(0, U));
  sorted.sort();
  const rankOf = new Int32Array(mMid).fill(-1);
  for (let r = 0; r < U; r++) rankOf[sorted[r]] = r;
  // L[i] = length of the longest increasing subsequence starting at i,
  // via a Fenwick tree of suffix maxima over ranks, scanned backwards.
  const R = U;
  const bit = new Int32Array(R + 2);
  const L = new Int32Array(U);
  for (let i = U - 1; i >= 0; i--) {
    const r = rankOf[candNew[i]];
    let q = 0;
    for (let x = R - r - 1; x > 0; x -= x & -x) if (bit[x] > q) q = bit[x];
    L[i] = q + 1;
    for (let x = R - r; x <= R; x += x & -x) if (L[i] > bit[x]) bit[x] = L[i];
  }
  let maxL = 0;
  for (let i = 0; i < U; i++) if (L[i] > maxL) maxL = L[i];
  // Greedy earliest pick: the first candidate that can still complete
  // a subsequence of the length still needed.
  const chainOld = new Int32Array(maxL);
  const chainNew = new Int32Array(maxL);
  let remaining = maxL;
  let curP = -1;
  let c = 0;
  for (let i = 0; i < U && remaining > 0; i++) {
    if (candNew[i] > curP && L[i] >= remaining) {
      chainOld[c] = candOld[i];
      chainNew[c] = candNew[i];
      c++;
      curP = candNew[i];
      remaining--;
    }
  }
  return { old: chainOld, new: chainNew, len: c };
}

// Lower bound: first index in arr[0..len) with value > v.
function upperBound(arr, len, v) {
  let lo = 0;
  let hi = len;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ---------------------------------------------------------------- run

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('diff-speed: the input is { old, new }, two strings');
  }
  const bufOld = Buffer.from(input.old, 'utf8');
  const bufNew = Buffer.from(input.new, 'utf8');
  const oldStarts = scanLines(bufOld);
  const newStarts = scanLines(bufNew);
  const n = oldStarts.length;
  const m = newStarts.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && lineBytesEqual(bufOld, oldStarts, prefix, bufNew, newStarts, prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < n - prefix &&
    suffix < m - prefix &&
    lineBytesEqual(bufOld, oldStarts, n - 1 - suffix, bufNew, newStarts, m - 1 - suffix)
  ) {
    suffix++;
  }
  const o0 = prefix;
  const o1 = n - suffix;
  const p0 = prefix;
  const p1 = m - suffix;
  const nMid = o1 - o0;
  const mMid = p1 - p0;

  // Intern the middle region's lines to integer ids, counting
  // occurrences in each text as we go.
  const maxIds = nMid + mMid + 1;
  let cap = 1024;
  while (cap < maxIds * 1.5) cap *= 2;
  const table = makeTable(cap, maxIds);
  const bufs = [bufOld, bufNew];
  const oldIds = new Int32Array(nMid);
  const newIds = new Int32Array(mMid);
  const cntOld = new Int32Array(maxIds);
  const cntNew = new Int32Array(maxIds);
  const firstOld = new Int32Array(maxIds); // position + 1, 0 = unseen
  const firstNew = new Int32Array(maxIds);
  for (let i = 0; i < nMid; i++) {
    const s = oldStarts[o0 + i];
    const e = lineEnd(oldStarts, o0 + i, bufOld.length);
    const id = tableIntern(table, bufs, 0, bufOld, s, e);
    oldIds[i] = id;
    if (cntOld[id] === 0) firstOld[id] = i + 1;
    cntOld[id]++;
  }
  for (let j = 0; j < mMid; j++) {
    const s = newStarts[p0 + j];
    const e = lineEnd(newStarts, p0 + j, bufNew.length);
    const id = tableIntern(table, bufs, 1, bufNew, s, e);
    newIds[j] = id;
    if (cntNew[id] === 0) firstNew[id] = j + 1;
    cntNew[id]++;
  }

  // Anchor candidates: lines occurring exactly once in each middle text,
  // in old order.
  const candOld = new Int32Array(nMid);
  const candNew = new Int32Array(nMid);
  let U = 0;
  for (let i = 0; i < nMid; i++) {
    const id = oldIds[i];
    if (cntOld[id] === 1 && cntNew[id] === 1) {
      candOld[U] = i;
      candNew[U] = firstNew[id] - 1;
      U++;
    }
  }
  const lis = lisChain(candOld, candNew, U, mMid);
  let chainOld = lis.old;
  let chainNew = lis.new;
  let C = lis.len;

  // (a) Verify each anchor: an exact search of the region spanning its
  // neighbouring anchors must keep it, or it is dropped. Anchors joined
  // by empty gaps are verified together against the region spanning the
  // whole run: an anchor between two adjacent anchors sees only itself,
  // but the run's region can show a repeated line elsewhere winning the
  // trade, and the search, not a pattern, decides that.
  if (C > 0) {
    const kept = new Uint8Array(C).fill(1);
    let c = 0;
    while (c < C) {
      let j = c;
      while (
        j + 1 < C &&
        chainOld[j + 1] === chainOld[j] + 1 &&
        chainNew[j + 1] === chainNew[j] + 1
      ) {
        j++;
      }
      const oPrev = c > 0 ? chainOld[c - 1] : -1;
      const oNext = j + 1 < C ? chainOld[j + 1] : nMid;
      const pPrev = c > 0 ? chainNew[c - 1] : -1;
      const pNext = j + 1 < C ? chainNew[j + 1] : mMid;
      if (oNext - oPrev - 1 + (pNext - pPrev - 1) <= VERIFY_MAX_LINES) {
        myersRuns(oldIds, oPrev + 1, oNext, newIds, pPrev + 1, pNext);
        for (let a = c; a <= j; a++) {
          let oPos = oPrev + 1;
          let isKept = false;
          for (let r = 0; r < tmpKind.length; r++) {
            const kind = tmpKind[r];
            const cnt = tmpCount[r];
            if (kind === KEEP) {
              if (chainOld[a] >= oPos && chainOld[a] < oPos + cnt) {
                isKept = true;
                break;
              }
              oPos += cnt;
            } else if (kind === DEL) {
              oPos += cnt;
            }
          }
          if (!isKept) kept[a] = 0;
        }
      }
      c = j + 1;
    }
    let w = 0;
    for (let k = 0; k < C; k++) {
      if (kept[k]) {
        chainOld[w] = chainOld[k];
        chainNew[w] = chainNew[k];
        w++;
      }
    }
    C = w;
  }

  // (b) Contested intervals: a non-chain anchor crossing the chain
  // (old order vs new order inverted) makes the span from the chain
  // anchor before its first crossed anchor to the one after its last
  // crossed anchor contested; that span is re-solved whole.
  const inChain = new Uint8Array(maxIds);
  for (let c = 0; c < C; c++) inChain[oldIds[chainOld[c]]] = 1;
  const intervals = [];
  for (let i = 0; i < nMid; i++) {
    const id = oldIds[i];
    if (cntOld[id] !== 1 || cntNew[id] !== 1 || inChain[id]) continue;
    const op = i;
    const np = firstNew[id] - 1;
    // Chain anchors crossed: old < op but new > np, or old > op but
    // new < np. Both orders are the same chain order, so the crossed
    // set is one contiguous run.
    const idx = upperBound(chainOld, C, op); // first chain old > op
    const j = upperBound(chainNew, C, np) - 1; // last chain new <= np
    const firstCrossed = Math.min(j + 1, idx);
    const lastCrossed = Math.max(idx - 1, j);
    if (firstCrossed <= lastCrossed) intervals.push([firstCrossed - 1, lastCrossed + 1]);
  }
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const iv of intervals) {
    const last = merged[merged.length - 1];
    if (last !== undefined && iv[0] <= last[1]) {
      if (iv[1] > last[1]) last[1] = iv[1];
    } else {
      merged.push([iv[0], iv[1]]);
    }
  }
  // Guard: an oversized interval is left to the chain.
  const keptIntervals = [];
  for (const [s, e] of merged) {
    const oS = s < 0 ? 0 : chainOld[s];
    const oE = e >= C ? nMid : chainOld[e] + 1;
    const pS = s < 0 ? 0 : chainNew[s];
    const pE = e >= C ? mMid : chainNew[e] + 1;
    if (oE - oS + (pE - pS) > CONTEST_MAX_LINES) continue;
    keptIntervals.push([s, e]);
  }

  // Stitch the middle runs: gap searches between consecutive anchors,
  // whole-interval searches over contested spans. A contested span is
  // re-solved whole only when that is strictly shorter than the chain's
  // own gap solution for the span: on a tie the small-region gap search
  // is the one faithful to the reference's global search, and the whole
  // search's only job is to repair a chain that is genuinely longer.
  const masterKind = [];
  const masterCount = [];
  const mPush = (kind, count) => {
    if (count <= 0) return;
    const q = masterKind.length;
    if (q > 0 && masterKind[q - 1] === kind) masterCount[q - 1] += count;
    else {
      masterKind.push(kind);
      masterCount.push(count);
    }
  };
  const mAppendTmp = () => {
    for (let r = 0; r < tmpKind.length; r++) mPush(tmpKind[r], tmpCount[r]);
  };
  // Temporary run lists for the two candidates of a contested span.
  const candKind = [];
  const candCount = [];
  const cPush = (kind, count) => {
    if (count <= 0) return;
    const q = candKind.length;
    if (q > 0 && candKind[q - 1] === kind) candCount[q - 1] += count;
    else {
      candKind.push(kind);
      candCount.push(count);
    }
  };
  const cAppendTmp = () => {
    for (let r = 0; r < tmpKind.length; r++) cPush(tmpKind[r], tmpCount[r]);
  };
  const candCost = () => {
    let cost = 0;
    for (let r = 0; r < candKind.length; r++) if (candKind[r] !== KEEP) cost += candCount[r];
    return cost;
  };
  let pos = -1; // last emitted anchor index; -1 = start of middle
  let iv = 0;
  while (pos < C) {
    if (iv < keptIntervals.length && keptIntervals[iv][0] === pos) {
      const [s, e] = keptIntervals[iv];
      // Candidate A: the whole span, solved at once (boundaries excluded).
      const oS = s < 0 ? 0 : chainOld[s] + 1;
      const oE = e >= C ? nMid : chainOld[e];
      const pS = s < 0 ? 0 : chainNew[s] + 1;
      const pE = e >= C ? mMid : chainNew[e];
      candKind.length = 0;
      candCount.length = 0;
      if (oS < oE || pS < pE) {
        myersRuns(oldIds, oS, oE, newIds, pS, pE);
        cAppendTmp();
      }
      const costA = candCost();
      const aKind = candKind.slice();
      const aCount = candCount.slice();
      // Candidate B: the chain's own gap solution for the same span.
      candKind.length = 0;
      candCount.length = 0;
      for (let k = s; k < e; k++) {
        const goS = k < 0 ? 0 : chainOld[k] + 1;
        const goE = k + 1 >= C ? nMid : chainOld[k + 1];
        const gpS = k < 0 ? 0 : chainNew[k] + 1;
        const gpE = k + 1 >= C ? mMid : chainNew[k + 1];
        if (goS < goE || gpS < gpE) {
          myersRuns(oldIds, goS, goE, newIds, gpS, gpE);
          cAppendTmp();
        }
        if (k + 1 < e) cPush(KEEP, 1); // internal anchor
      }
      const costB = candCost();
      if (costA < costB) {
        for (let r = 0; r < aKind.length; r++) mPush(aKind[r], aCount[r]);
      } else {
        for (let r = 0; r < candKind.length; r++) mPush(candKind[r], candCount[r]);
      }
      pos = e;
      iv++;
      if (e < C) mPush(KEEP, 1); // the end anchor itself
    } else {
      const nxt = pos + 1;
      const oS = pos < 0 ? 0 : chainOld[pos] + 1;
      const oE = nxt >= C ? nMid : chainOld[nxt];
      const pS = pos < 0 ? 0 : chainNew[pos] + 1;
      const pE = nxt >= C ? mMid : chainNew[nxt];
      if (oS < oE || pS < pE) {
        myersRuns(oldIds, oS, oE, newIds, pS, pE);
        mAppendTmp();
      }
      pos = nxt;
      if (nxt < C) mPush(KEEP, 1); // the anchor line itself
    }
  }

  // Full runs: kept prefix, middle runs, kept suffix.
  const fullKind = [];
  const fullCount = [];
  const fPush = (kind, count) => {
    if (count <= 0) return;
    const q = fullKind.length;
    if (q > 0 && fullKind[q - 1] === kind) fullCount[q - 1] += count;
    else {
      fullKind.push(kind);
      fullCount.push(count);
    }
  };
  fPush(KEEP, prefix);
  for (let r = 0; r < masterKind.length; r++) fPush(masterKind[r], masterCount[r]);
  fPush(KEEP, suffix);

  // The change runs: each a stretch of deletions and insertions between
  // two kept lines, at old line o and new line p.
  const chO = [];
  const chP = [];
  const chD = [];
  const chI = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let r = 0; r < fullKind.length; r++) {
    const kind = fullKind[r];
    const cnt = fullCount[r];
    if (kind === KEEP) {
      o += cnt;
      p += cnt;
      continue;
    }
    const nc = chO.length;
    if (nc > 0 && chO[nc - 1] + chD[nc - 1] === o && chP[nc - 1] + chI[nc - 1] === p) {
      if (kind === DEL) {
        chD[nc - 1] += cnt;
        deleted += cnt;
      } else {
        chI[nc - 1] += cnt;
        inserted += cnt;
      }
    } else {
      chO.push(o);
      chP.push(p);
      chD.push(kind === DEL ? cnt : 0);
      chI.push(kind === INS ? cnt : 0);
      if (kind === DEL) deleted += cnt;
      else inserted += cnt;
    }
    if (kind === DEL) o += cnt;
    else p += cnt;
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunkFirst = [];
  const hunkLast = [];
  for (let c = 0; c < chO.length; c++) {
    const nh = hunkFirst.length;
    if (nh > 0) {
      const prev = hunkLast[nh - 1] - 1;
      if (chO[c] - (chO[prev] + chD[prev]) <= 2 * CONTEXT) {
        hunkLast[nh - 1] = c + 1;
        continue;
      }
    }
    hunkFirst.push(c);
    hunkLast.push(c + 1);
  }

  // Emit the patch into one pre-sized Buffer.
  const upper = bufOld.length + bufNew.length + 64 * (n + m) + 1024;
  const out = Buffer.allocUnsafe(upper);
  let cur = 0;
  const putStr = (s) => {
    cur += out.write(s, cur, 'ascii');
  };
  const putLine = (op, buf, starts, idx) => {
    const s = starts[idx];
    const e = idx + 1 < starts.length ? starts[idx + 1] : buf.length;
    out[cur++] = op;
    buf.copy(out, cur, s, e);
    cur += e - s;
    if (buf[e - 1] !== 10) {
      out[cur++] = 10;
      out[cur++] = 37;
      out[cur++] = 10;
    }
  };
  putStr(`makefun-diff/1 old=${n} new=${m} hunks=${hunkFirst.length} deleted=${deleted} inserted=${inserted}\n`);
  for (let h = 0; h < hunkFirst.length; h++) {
    const first = hunkFirst[h];
    const last = hunkLast[h] - 1;
    const oldStart = Math.max(0, chO[first] - CONTEXT);
    const newStart = chP[first] - (chO[first] - oldStart);
    const after = Math.min(CONTEXT, n - (chO[last] + chD[last]));
    const oldEnd = chO[last] + chD[last] + after;
    const newEnd = chP[last] + chI[last] + after;
    putStr(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let c = first; c <= last; c++) {
      for (; at < chO[c]; at++) putLine(61, bufOld, oldStarts, at);
      for (let i = 0; i < chD[c]; i++) putLine(45, bufOld, oldStarts, chO[c] + i);
      for (let i = 0; i < chI[c]; i++) putLine(43, bufNew, newStarts, chP[c] + i);
      at = chO[c] + chD[c];
    }
    for (; at < oldEnd; at++) putLine(61, bufOld, oldStarts, at);
  }
  return out.subarray(0, cur).toString('utf8');
}
