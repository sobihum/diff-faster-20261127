# Profile v1 — before v2 optimization

Date: 28 Nov 2026. Machine: this VM, Node v24.22.1, shared/throttled CPU.
Method: `node --cpu-prof` over 40 iterations × 4 practice cases (160 warm
`run()` calls, 6,936 samples), plus `process.cpuUsage` medians per case
(7 runs, 2 warmup). No source was read for this profile — attribution is
from the profiler's function names plus the v1 README's pipeline
description and the `bench/ANALYSIS.md` microbenchmarks.

## Where v1's warm in-process time goes (practice set)

| function (cpu-prof) | samples | share | what it is (README pipeline) |
|---|---:|---:|---|
| `diffMiddle` @solve.js:208 | 3,497 | **50.4%** | middle-region work: intern (Map<string,number>) + counts + unique anchors + LIS + anchor verification + contested-interval re-solve |
| `gapMyers` @solve.js:101 | 1,495 | 21.6% | exact Myers per gap between anchors |
| `tokenize` @solve.js:46 | 563 | 8.1% | `split('\n')` + re-adding `'\n'` (~240k strings/set) |
| GC | 433 | 6.2% | churn from split + Map + per-gap allocations |
| `buildPatch` @solve.js:464 | 365 | 5.3% | patch assembly (array push + join, ~470–490 KB/case out) |
| `run` @solve.js:527 | 256 | 3.7% | prefix/suffix trim, stitching, orchestration |
| rest | ~327 | 4.7% | `newNode`/`emitRuns`/`written` helpers etc. |

Warm in-process CPU per case (median of 7): g-0001 54 ms, g-0002 45 ms,
g-0003 54 ms, g-0004 38 ms → **~191 ms/set** warm. The subprocess number
the coordinator measured (~1,010 ms/set) is dominated by cold start:
Node startup (~112 ms CPU) + `JSON.parse` of the 8.2 MB `cases.json` +
cold JIT/GC on first use. So the subprocess floor for ANY entry here is
roughly 170–250 ms/set; the `run()` work itself is the part v2 can move.

## What the numbers say (read before optimizing)

1. **Interning dominates.** `diffMiddle` is half the profile, and the
   ANALYSIS.md microbenchmarks put the `Map<string,number>` intern alone
   at ~430–558 ms/set (wall): V8 hashing ~50k distinct long strings per
   case plus `split` allocating ~240k strings/set. That is the single
   biggest line item — not Myers (already collapsed ~100× by anchoring),
   not the patch build (~6 ms/set).
2. **Tokenize is second.** `split('\n')` + re-adding `'\n'` is 8% of the
   profile and ~105 ms/set (wall) in microbenchmarks, and it feeds the
   intern cost (every line becomes a fresh string that must then be
   hashed). Killing both together is the win: never materialize lines
   as strings at all.
3. **Gap Myers is already cheap** (21.6%, and mostly the per-gap
   allocation/setup rather than the D² work — gaps are ≤83 lines, Σgap²
   ≈ 1e5 vs D² ≈ 1.4e7). Keep the algorithm, make it allocation-free
   with reused scratch.
4. **Patch build is cheap** (5.3%) but string `join` over ~100k pieces
   still allocates; a single pre-sized Buffer + `copy` should shave it
   and the GC share with it.
5. **GC at 6.2%** is the tax on all of the above; fewer allocations
   (no split strings, no Map, reused typed arrays) attacks it directly.

## v2 design decision (from this profile)

Byte-level, single pass: `Buffer.from(text,'utf8')` per text, one scan
with native `indexOf(0x0A)` for line boundaries + word-at-a-time FNV-1a
hash per line, flat open-addressing `Int32Array` hash table keyed by the
32-bit hash (byte-compare on collision — never trust the hash alone),
integer ids everywhere downstream, reused scratch for every Myers call,
patch emitted into one pre-sized Buffer. Expected effect: the ~58%
(tokenize + intern) collapses to one cheap byte scan + table probes;
everything else stays algorithmically identical to v1 (same anchor
verification and contested-interval rules), so correctness risk is
concentrated in the tokenizer/table, which the differential tests cover.
