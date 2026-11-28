# Diff faster — makefun-diff 1.0.0, exact and fast

[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/c/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/sobihum/diff-faster-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/sobihum/diff-faster-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A fast, exact replacement for makefun-diff 1.0.0. `run({ old, new })`
returns byte-for-byte the patch makefun-diff returns for the same two
texts: the same header line, the same hunks, the same runs of kept /
deleted / inserted lines.

## How it works

The reference spends ~99% of its time in Myers's greedy search, whose
cost grows with the square of the edit distance (about 3,800 edits per
case here). This entry instead works byte-level and never materialises
a line as a string:

1. Turns both texts into Buffers and scans each once with
   `indexOf(0x0A)` for line boundaries, hashing every line with a
   word-at-a-time FNV-1a 32-bit hash as it goes.
2. Trims the common prefix, then the common suffix.
3. Gives each distinct middle line an integer id from a flat
   open-addressing `Int32Array` hash table keyed by the 32-bit hash,
   byte-comparing on every probe (the hash is never trusted alone),
   counting occurrences in each text as it goes.
4. Takes the lines occurring exactly once in each text as anchors and
   keeps their longest increasing subsequence (lexicographically
   smallest by old position among the longest), then **verifies each
   anchor** by an exact search of the region spanning its neighbours
   (anchors joined by empty gaps are verified together against the
   region spanning their whole run), dropping the ones that search
   does not keep (a unique line trading places with a repeated line
   is not always on the reference's path, and the search, not a
   pattern, decides that).
5. Runs Myers's greedy search, with the reference's exact rule
   (deletion preferred on ties, no edge pruning, snake-follow every
   equal run), independently on each small gap between consecutive
   anchors — **except where anchors outside the chain cross it** (a
   moved block against the text it moved past): such a contested run
   is re-solved whole by an exact search of its region, and the whole
   solution replaces the chain's gap solution only when it is
   strictly shorter (on a tie the small gap search is the faithful
   one).
6. Builds the patch into one pre-sized Buffer with the reference's
   hunk rule (3 context lines, runs at most 6 kept lines apart share
   a hunk, deletions before insertions, `%` after a final line with
   no newline), then turns it into a string once.

All searches run on integer ids in reusable typed arrays (no object
allocated per diagonal step), so the quadratic term collapses by about
two orders of magnitude. Everything is deterministic: no randomness,
no clock, no I/O, no state shared between cases. Pure JavaScript, no
dependencies.

## How to run

```sh
# As the harness runs it (Node 22.18+):
MAKEFUN_INPUT_DIR=<dir with cases.json> MAKEFUN_OUTPUT_DIR=<out dir> node main.ts
```

`main.ts` reads every case from `$MAKEFUN_INPUT_DIR/cases.json`
(`/input/cases.json` in the container), answers each one alone with
`run()` from `solve.js`, and writes `$MAKEFUN_OUTPUT_DIR/answers.json`.
It turns V8's incremental marking off before importing `solve.js`, as
the house baseline does.

## Verification

- Practice set: **4/4 byte-identical** to `practice/reference/expected.json`.
- Fresh sets drawn with the kit generator (random 64-hex seeds):
  **44/44 sets (176/176 cases)** byte-identical to the oracle
  (v1), plus a fixed-seed battery of **200/200 sets (800/800 cases)**
  for v2. An ablation without the anchor-verification and
  contested-interval fixes fails 2/800 cases in that battery, so
  both fixes are load-bearing.
- Hand-built edge cases (identical/empty/one-line/only-newline/CRLF/
  no-trailing-newline/all-lines-equal/swapped lines/doubled lines/
  grown-shrunk repeated runs/moved blocks): **35/35** vs the oracle.
- Determinism: two runs on the practice set produce byte-identical
  `answers.json` (same sha256).
- `grade-local`: **4/4 passed**, L1 regrade reproduced byte for byte.

## Benchmark

Local VM (Node v24.22.1, shared/throttled CPU — absolute ms here are
inflated ~5–10× vs a fast dedicated core; use the ratio, not the ms).
Median of 3 runs, CPU user+sys of the child process, practice set,
independently re-measured by the coordinator (the builder's median-5
numbers in brackets):

| entry | CPU / set | wall / set |
|-------|----------:|-----------:|
| this entry (v2, byte-level) | **735 ms** [719 ms] | — [529 ms] |
| v1 (string/Map anchors) | 951 ms [897 ms] | — [654 ms] |
| house baseline (makefun-diff 1.0.0) | 1,899 ms [1,726 ms] | — [1,548 ms] |

Speedup: **~2.6×** vs the baseline on the same machine
(**~1.3×** vs v1). The remaining cost is cold start: a no-op stub
entry already costs ~213 ms/set here (Node startup + JSON.parse),
and v2's `run()` pays ~4.4× its warm cost on a cold process
(warm `run()` is 116 ms/set vs 191 ms/set for v1), so further
pure-JS gains are bounded by cold JIT/GC, not by the algorithm.
(The baseline measured 3,303 ms on this VM earlier in the day and
1,726–1,899 ms at these runs; the VM load moves the absolutes, the
ratio is the stable signal.)

## Layout

- `main.ts` — driver (reads cases, answers each with `run`, writes answers).
- `solve.js` — the diff itself (`run(input)`).
- `tests/` — differential tests vs the vendor oracle, fresh-set
  generator/comparator, edge cases, benchmark harness.
- `bench/` — the analyst's measurement notes and scripts
  (`bench/ANALYSIS.md`), the v1 profile (`bench/PROFILE-V2.md`)
  and the v2 build report (`bench/V2-REPORT.md`).
