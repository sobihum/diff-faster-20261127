#!/bin/bash
# Baseline timing: full set, 5 runs, /usr/bin/time -v
KIT=/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit
for i in 1 2 3 4 5; do
  rm -rf base-out; mkdir -p base-out
  /usr/bin/time -v env MAKEFUN_INPUT_DIR=$KIT/practice/input MAKEFUN_OUTPUT_DIR=$PWD/base-out node $KIT/baselines/makefun-diff/main.ts 2>&1 | grep -E "Elapsed|User time|System time|Maximum resident" | tr '\n' ' '
  echo " run=$i"
done
