# Diff faster (diff-speed-01-run-20261126) — benchmark & analysis

Date: 28 Nov 2026. Machine: this VM, Node v24.22.1, shared/throttled CPU
(1.5 CPU cgroup). **All absolute ms here are inflated ~5–10× vs a fast
dedicated core** (calibration: a 10M-element Int32Array add loop takes
120–280 ms here vs ~15 ms expected; run-to-run spread is large).
Use the *ratios* and the *rankings* of components, not the absolute ms.
The grading machine is different; compare only measurements taken
side-by-side on the same machine.

Work dir: `~/workspace/diff-faster-20261127/bench/`
Kit: `~/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit/`

## 1. Practice-case characterization

| case | old lines | new lines | old bytes | new bytes | common prefix | common suffix | D = del+ins | hunks | expected bytes |
|------|----------:|----------:|----------:|----------:|--------------:|--------------:|------------:|------:|---------------:|
| g-0001 | 27,072 | 27,371 | 1,065,292 | 1,077,085 | 10 | 0 | 1,747+2,046 = **3,793** | 1,042 | 491,454 |
| g-0002 | 25,134 | 25,347 | 972,055 | 983,134 | 7 | 0 | 1,883+2,096 = **3,979** | 1,014 | 493,870 |
| g-0003 | 31,524 | 31,817 | 1,232,389 | 1,244,267 | 2 | 0 | 1,592+1,885 = **3,477** | 1,057 | 470,478 |
| g-0004 | 21,584 | 21,869 | 840,654 | 853,688 | 0 | 0 | 1,727+2,012 = **3,739** | 922 | 466,296 |

Totals per set: ~105k old lines, ~108k new lines, ~3.9 MB old text, D ≈ 3,500–4,000 per case.

Uniqueness (lines occurring exactly once in old **and** exactly once in new):

| case | unique 1×/1× (whole text) | % of old lines | unique inside middle region | distinct old / distinct new |
|------|---------------------------:|---------------:|----------------------------:|----------------------------:|
| g-0001 | 18,590 | 68.7% | 18,584 / 27,062 | 19,651 / 19,786 |
| g-0002 | 17,322 | 68.9% | 17,318 / 25,127 | 18,471 / 18,542 |
| g-0003 | 22,327 | 70.8% | 22,325 / 31,522 | 23,283 / 23,425 |
| g-0004 | 14,820 | 68.7% | 14,820 / 21,584 | 15,907 / 16,014 |

Key facts: ~69% of all lines are unique-in-both; the common prefix/suffix
trim in `diffPatch` removes almost nothing (0–10 lines) because edits are
spread over the whole text including the first/last lines; ~1,000 hunks per
case with ~3.5–4 changed lines per hunk on average.

## 2. Baseline benchmark (house makefun-diff 1.0.0)

Method: `node baselines/makefun-diff/main.ts` with
`MAKEFUN_INPUT_DIR`/`MAKEFUN_OUTPUT_DIR` set; CPU = user+sys of the child
via Python `resource.getrusage(RUSAGE_CHILDREN)`, median of 5 runs.
(`/usr/bin/time` does not exist on this VM.)

| run | CPU / set | wall / set |
|-----|----------:|-----------:|
| full set, median of 5 | **3,303 ms** | 9,220 ms |
| full set, all 5 runs (CPU) | 3,093 / 3,306 / 3,391 / 3,110 / 3,303 ms | 10,498 / 9,220 / 12,595 / 7,594 / 8,483 ms |

Per-case (single-case `cases.json`, median of 5, includes one Node
startup + one small JSON.parse each):

| case | CPU | wall |
|------|----:|-----:|
| g-0001 | 919 ms | 1,194 ms |
| g-0002 | 973 ms | 1,385 ms |
| g-0003 | 840 ms | 1,212 ms |
| g-0004 | 892 ms | 1,305 ms |
| sum | 3,624 ms | — |

(Sum of per-case ≈ full-set number, consistent within noise.)

Null-entry control (same driver shape, no diff work — Node startup +
`JSON.parse` of the 8.2 MB `cases.json` + write): **CPU median 162 ms**
of which bare `node -e ''` startup alone is **112 ms CPU**. So the
driver's parse+write costs ~50 ms CPU here; the harness subtracts the
null entry, so startup does not count against an entry, but the
`JSON.parse` inside `main.ts` most likely does.

Correctness: `grade-local` (see §4) scores the baseline 4/4, and
`diffPatch` output was verified byte-identical to `expected.json` for
all 4 cases in-process.

### Where the baseline's time goes (in-process `process.cpuUsage`, median of 5)

| case | tokenize (both texts) | `diffPatch` total | Myers + patch ≈ total − tokenize | Myers share |
|------|----------------------:|------------------:|--------------------------------:|------------:|
| g-0001 | 7 ms | 431 ms | 424 ms | 98% |
| g-0002 | 6 ms | 469 ms | 463 ms | 99% |
| g-0003 | 5 ms | 369 ms | 364 ms | 99% |
| g-0004 | 4 ms | 343 ms | 339 ms | 99% |

(Patch `join` is ~1.5 ms/case — negligible — so "Myers + patch" is
essentially all Myers `editRuns`.) In-process totals (~1.6 s/set) are
lower than subprocess CPU (3.3 s/set) because a single process reuses
warm JIT/GC state; the subprocess number is the honest end-to-end one.

Why Myers is slow here: D ≈ 3,800 ⇒ the greedy loop runs
D²/2 ≈ 7M diagonal steps per case, and **every step allocates**:
`addToPath` builds a fresh `{oldPos, lastComponent}` object and a fresh
component node per edit, `extractCommon` mutates paths, and the final
`runsOf` walks a ~3,800-node linked list. ~7M small-object allocations
+ GC + string comparisons in the snake-following is the whole cost.
Tokenize is ~1–2% of it.

## 3. Micro-benchmarks of the pure-JS budget (median of 5, wall clock)

| component | per case (median) | per set (sum of medians) |
|-----------|------------------:|-------------------------:|
| `JSON.parse` cases.json (8.2 MB) | — | ~103–354 ms wall (very noisy; CPU-based estimate ≈ 50 ms, see §2) |
| tokenize = `split('\n')` + re-add `\n`, old+new | 21–28 ms | **~105 ms** |
| intern = `Map<string,number>` over all old+new lines | 88–196 ms | **~558 ms** |
| intern + build `Int32Array` id arrays | 93–120 ms | **~431 ms** |
| patch build = array push + `join` (~470–490 KB out) | ~1.5–1.7 ms | **~6 ms** |
| full line-compare scan (27k `===`) | 0.5 ms | ~2 ms |
| anchor prep (intern + counts + unique-match pass) | 77–164 ms | **~424 ms** |

Caveats: wall-clock medians on this throttled VM are noisy (individual
runs spread 3–10×); the in-process CPU numbers in §2 (tokenize 4–7 ms/case)
are the more reliable shape. The ordering is stable across repeats:
**interning dominates, tokenize is second, patch build is free,
string `===` is free.**

The intern cost is the Map hashing ~50k distinct long strings per case
(V8 computes each fresh string's hash on first use) plus the `split`
allocating ~50k strings. Any design that interns every line pays this;
it is the single biggest line item in a pure-JS entry — on this VM
~400–550 ms/set, i.e. ~13–17% of the baseline's 3,303 ms. On a fast
grading core the same work is plausibly ~5–10× cheaper, but it is still
the budget to beat: the whole entry must fit in roughly the cost of
one intern pass plus a little.

## 4. grade-local

Working command (from inside the kit dir; `--driver process` — docker
was not attempted):

```
NODE_USE_ENV_PROXY=1 node cli/makefun.mjs grade-local --kit . --bot baselines/makefun-diff --driver process
```

Result: kit verified (31 files), baseline @ worktree, 2 executions,
`scores {"cases_passed":4,"cases_total":4,"passed":1}`, 4/4 points,
L1 regrade reproduced byte for byte, `result_sha256
2896e97769cd24d472831e91ad7b01e20020822fde81cd237f559135c81f30d1`.
(No `cpu_us` printed in this output — local CPU must be measured
with the §2 method.)

## 5. Anchor analysis — the decisive numbers

Unique-line anchors (line occurring exactly once in old and once in new)
+ longest increasing subsequence (LIS) on their new-positions:

| case | anchor candidates | LIS anchors | gaps | max gap (old+new lines) | gaps >20 lines | gaps >100 lines | Σ (go+gn)² over gaps | full (N+M)² | ratio |
|------|------------------:|------------:|-----:|------------------------:|---------------:|----------------:|---------------------:|------------:|------:|
| g-0001 | 18,590 | 18,297 | 18,298 | 83 | 55 | 0 | 167,929 | 2,964,040,249 | 5.7e-5 |
| g-0002 | 17,322 | 17,011 | 17,012 | 80 | 41 | 0 | 128,041 | 2,548,331,361 | 5.0e-5 |
| g-0003 | 22,327 | 22,034 | 22,035 | 73 | 38 | 0 | 115,621 | 4,012,082,281 | 2.9e-5 |
| g-0004 | 14,820 | 14,533 | 14,534 | 73 | 32 | 0 | 100,417 | 1,888,163,209 | 5.3e-5 |

Full Myers D² ≈ 12–16M per case. The sum of squared gap sizes is
~100–168k — **~100× smaller**. Max gap is 73–83 lines total; no gap
exceeds 100 lines; only ~40–55 gaps per case exceed 20 lines. The
per-gap edit count is bounded by the gap size, so per-gap Myers work is
microscopic: the quadratic term essentially disappears.

Why anchors are safe (standard patience argument): a line occurring
exactly once in each text must be matched in *every* shortest edit
script — deleting it and re-inserting it costs 2 edits vs 0, and keeping
it can never hurt since it is unique. So the LIS of unique-line pairs
lies on a shortest path. The remaining risk is **not** whether anchors
are on a shortest path, but whether the *tie-break* (which of several
shortest scripts makefun-diff's greedy Myers picks — deletion preferred
on ties, furthest-x) is reproduced gap-by-gap. That must be verified
empirically (see recommendations).

## 6. Conclusions

1. **Baseline time is ~99% Myers `editRuns`, ~1% tokenize, ~0% patch
   build.** The 3,303 ms CPU/set is ~7M diagonal steps/case × object
   allocation + string compares + GC. Any fix must kill the D² term,
   not shave tokenize.
2. **In a pure-JS replacement the budget is dominated by interning.**
   Tokenize+intern is the floor: ~500 ms/set on this VM (~15% of
   baseline), patch build ~6 ms/set, line `===` ~free. A design that
   interns twice, or interns with extra passes/copies, doubles the
   floor. One Map, one pass, straight into `Int32Array`s.
3. **Anchor + per-gap Myers collapses the quadratic term ~100×.**
   Gaps are ≤83 lines; Σ(gap)² ≈ 1e5 vs D² ≈ 1.4e7. Per-gap Myers over
   int ids with no allocation is then sub-millisecond work per case in
   principle.
4. **Target ≤10–20 ms/set on the grading machine: plausible, but not
   with a naive intern.** On this VM the intern alone is ~400–550 ms,
   but this VM is ~5–10× slower than a normal core and the harness's
   clock tick is 10 ms coarse (work under a tick reads 0 or one tick —
   that is very likely what the board's 0 µs / 0.7 ms / 1.5 ms entries
   are: true CPU below ~1 tick on most runs). The realistic goal is:
   true CPU as far below one 10 ms tick as possible, i.e. minimize
   string hashing — the only big term left after anchoring. If interning
   on the grading box costs ~5–15 ms/set, the entry lands around
   1–2 ticks; if it costs less, it reads 0. Either way it beats the
   baseline by ~100–1000× and is competitive for the paid places.
   A plain int-array Myers *without* anchors (D²/2 ≈ 7M cheap int steps)
   would be ~10–50 ms on a fast core — a viable fallback, but strictly
   worse than anchored.
5. **Do not chase the board's literal 0–1.5 ms.** Those numbers are
   tick-quantized; the ordering signal is "sub-tick". Optimize true CPU.

## 7. Recommendations for the builder

1. **Design: patience anchors + exact Myers per gap.** (a) Tokenize once
   per text with `split('\n')` (keep the `\n` in each line, last bare
   line as-is — exactly the vendor's `tokenize`). (b) Single intern
   pass: one `Map<string,number>`, old lines then new lines, writing
   `Int32Array` ids for both texts; simultaneously count occurrences
   per id in both texts (`Int32Array` counters). (c) Unique-in-both
   anchor pairs + LIS (patience, `O(U log U)`, U ≈ 18k) to get the
   anchor chain. (d) For each gap between consecutive anchors, run
   Myers **on the int-id slices** with the vendor's exact rule
   (deletion preferred on ties, no edge pruning, snake-follow every
   equal run, first path to reach both ends). (e) Emit the patch with
   the vendor's hunk/context logic (CONTEXT=3, runs ≤6 kept lines apart
   share a hunk, deletions before insertions, `%` after a bare final
   line) — reuse the vendor's patch-building code verbatim, operating
   on the run list; it costs ~6 ms/set.
2. **Myers per gap must be allocation-free.** Preallocate one `Int32Array`
   V per gap (size 2·D_gap+1, D_gap ≤ ~83) and a backpointer structure
   (e.g. store the V array per d, or parent indices in flat
   `Int32Array`s) — no objects per diagonal step. The baseline's
   per-step object allocation is the disease; do not reproduce it in
   miniature.
3. **Verify tie-break equivalence, don't assume it.** The anchor
   decomposition is exact for *shortest* scripts, but makefun-diff's
   greedy tie-break inside a gap must equal the global greedy path
   restricted to that gap. Test byte-identical output on (i) all 4
   practice cases, (ii) fresh sets drawn with the kit generator
   (`program/generator/draw.ts` + `subject/diff-pairs.mjs` — the
   generator is in the kit; draw several seeds, including CRLF and
   bare-final-newline cases, index % 5 == 0 / % 4 variants), (iii)
   adversarial small cases (repeated runs grown/shrunk, moved blocks,
   swapped lines — the generator's change types). If any mismatch
   appears, fall back to: full Myers over int ids (same tie-break,
   typed arrays, no allocation) — still ~100× faster than baseline —
   and keep anchors only as a fast path when the gap-local and global
   results agree on the test corpus.
4. **Keep `main.ts` as shipped** (native `JSON.parse` of `cases.json`,
   `JSON.stringify` of answers) and keep `--no-incremental-marking`.
   Do not write a JS JSON parser — native parse is faster than anything
   hand-rolled, and its cost (~50 ms CPU here) is inside the null
   subtraction only if the null entry also parses; assume it counts.
5. **Minimize string hashing.** The intern Map is the floor. Do not
   add a second hashing pass (e.g. don't hash lines again for a
   checksum, don't build string keys a second time). If profiling shows
   the Map still dominates on the target machine, consider interning
   only old lines in the Map and probing new lines against it (same
   number of hashes, but fewer Map growths), or a two-level scheme
   (hash by `(length, first-char, last-char)` buckets first) — only if
   measured faster, not on speculation.
6. **Determinism:** no `Math.random`, no `Date`, no iteration over
   anything order-sensitive except the anchor LIS (deterministic) and
   the Map (insertion order — deterministic given identical input).
   Two runs must be byte-identical.
7. **Size budget:** repo ≤ 1 MiB — a single `solve.js` plus the stock
   `main.ts` is far under it; no lookup tables needed.

## Appendix — scripts used (all in `bench/`)

- `characterize.mjs` — §1 numbers.
- `microbench.mjs` — §3 numbers.
- `profile-baseline.mjs` — §2 breakdown (imports vendor `index.js`).
- `gaps.mjs` — §5 anchor/gap numbers.
- `timeit.py` — subprocess CPU/wall via `getrusage(RUSAGE_CHILDREN)`.
- `run-baseline.sh`, `base-in-g-*/` — per-case input splits.
