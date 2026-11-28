# Diff-speed v2 — builder report (28 Nov 2026)

**Keputusan: JANGAN commit.** v2 lolos SEMUA verifikasi kebenaran, tapi
kecepatan subprocess hanya **1,25× vs v1** (gate: ≥2×). Repo dibiarkan di
v1 (commit `974d892`). Salinan solve.js v2 tersimpan di `/tmp/solve-v2.js`
(25 KB, ditulis dari nol dari spek vendor + README, tanpa membaca
solve.js v1).

## Desain v2 (byte-level, single pass)

- `Buffer.from(text,'utf8')` per teks; satu scan `indexOf(0x0A)` untuk
  batas garis; hash FNV-1a 32-bit word-at-a-time per garis.
- Hash table datar `Int32Array` open-addressing keyed hash 32-bit,
  byte-compare saat collide (hash tidak pernah dipercaya sendiri); id
  integer di semua tahap.
- Anchor = garis 1× di tiap teks (byte sama); LIS lexicographically
  smallest by old position (Fenwick suffix-max + greedy).
- (a) Verifikasi anchor: exact Myers atas region tetangga; anchor yang
  tidak disimpan dibuang. Perbaikan atas v1: anchor yang dihubungkan
  gap kosong diverifikasi BERSAMA terhadap region yang merentang seluruh
  run (satu anchor di antara dua anchor berdempetan hanya melihat dirinya
  sendiri, padahal tradeoff dengan garis berulang bisa ada di ujung run).
- (b) Interval contested (anchor non-rantai menyilangi rantai): diselesaikan
  UTUH dengan Myers eksak atas semua garis — TAPI hanya dipakai bila
  strictly lebih pendek dari solusi gap rantai untuk span yang sama; bila
  seri, solusi gap yang dipakai (region kecil lebih setia ke pencarian
  global referensi).
- Myers eksak tie-break deletion, scratch typed-array dipakai ulang
  (V snapshots + kinds, offset d*d); patch ke satu Buffer pra-alokasi.
- Guard: region verifikasi >4.000 baris dan interval >6.000 baris dilewati.

Tiga bug yang ditemukan & diperbaiki selama build (di solve.js v2):
1. `idHash` di `Int32Array` (signed) vs hash unsigned — hash ≥2³¹ tidak
   pernah cocok saat probe, tiap garis dapat id baru.
2. Trim prefix/suffix DI DALAM gap mengubah tie-break (trim memaksa garis
   berulang *terakhir* yang disimpan; referensi global menyimpan yang
   *pertama*). Trim hanya di level teks penuh; gap pakai greedy mentah.
3. `ensureMyersScratch` membuang isi saat grow (V rows hilang begitu
   D>127) — merusak interval besar. Sekarang copy isi lama.

## Verifikasi v2 (semua lolos)

| uji | hasil |
|---|---|
| practice vs `expected.json` | 4/4 byte-identik |
| edge case buatan (35, difftest.mjs) | 35/35 |
| set segar via `gen-fresh.mjs` (subprocess, seed acak) | 20/20 set, 80/80 kasus |
| baterai seed-tetap in-process (200 set) | 200/200 set, 800/800 kasus |
| determinisme (2 run main.ts, practice) | sha256 identik `2009ac33…` |
| grade-local | 4/4 points, L1 reproduced byte for byte |

Catatan grade-local: `authored 0.000000000 of 1357 counted lines` —
perlu dicek koordinator sebelum submit (bukan bagian gate tugas ini).

## A/B: perbaikan (a)+(b) itu bermakna

Varian V0 (verifikasi tetangga saja + interval selalu dipakai) pada baterai
200 set yang sama: **198/200 set, 798/800 kasus** — gagal set-102 g-0003
dan set-157 g-0002 (blok pindah + garis berulang; anchor unik dipertahankan
rantai padahal referensi menghapusnya demi `return;`/`---`). V2 (dengan
kedua perbaikan): **200/200, 800/800**. Jadi v2 lebih benar dari desain
v1-sebagaimana-saya-pahami, tapi itu bukan gate-nya.

## Benchmark (median 5 run, CPU user+sys subprocess, practice set)

| entri | CPU / set | wall / set |
|---|---|---|
| v2 | **719 ms** (588, 712, 719, 729, 761) | 529 ms |
| v1 | 897 ms (820, 897, 897, 901, 938) | 654 ms |
| baseline makefun-diff 1.0.0 | 1.726 ms | 1.548 ms |

Speedup: v2 vs v1 = **1,25×** subprocess (1,40× bila pakai angka koordinator
v1 1.010 ms/set); v2 vs baseline = 2,40×. **Gate ≥2× vs v1 (≤505 ms/set)
TIDAK tercapai.**

Warm `run()` in-process: v2 **116 ms/set** vs v1 191 ms/set (1,64×).
Breakdown warm v2: intern 43,6 / stitch 23,2 / scan 20,8 / verify 12,9 /
patch 7,7 / lis 6,4 / contest 1,8 ms/set.

## Kenapa 2× tidak tercapai (analisis)

Floor subprocess terukur: null-entry 135 ms/set; stub `run(){return ""}`
213 ms/set (startup + parse + stringify + import solve.js). Jadi
`run()` v2 cold ≈ 719 − 213 ≈ **506 ms/set**, vs warm 116 ms/set —
rasio cold/warm ≈ **4,4×** (cold JIT/GC atas ~700 baris JS + GC pertama).
Untuk ≤505 ms/set total, `run()` cold harus ≤235 ms, artinya warm
~55 ms — perlu memangkas warm run() lebih dari separuh (intern saja
43,6 ms). Tidak realistis dengan desain ini; cold-start-lah yang
mendominasi, bukan kecepatan `run()`.

## Yang tidak dilakukan

- Tidak push, tidak submit, tidak baca/minta private key (sesuai tugas).
- README.md tidak diubah (angka v2 tidak dimasukkan karena tidak commit).
- solve.js v1 dikembalikan via `git checkout` (HEAD `974d892`);
  difftest v1 39/39 setelah restore.
