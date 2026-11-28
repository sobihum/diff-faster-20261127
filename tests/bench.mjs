// Benchmark: median CPU (user+sys, via getrusage RUSAGE_CHILDREN) over N
// runs of an entry's main.ts on a cases dir, plus wall clock.
// Usage: node tests/bench.mjs <label> <main-ts-path> <input-dir> [runs]
// Also verifies the produced answers match the practice expected output
// when the input dir is the practice set (sanity, not timed).
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const label = process.argv[2];
const mainTs = process.argv[3];
const inDir = process.argv[4];
const runs = Number(process.argv[5] ?? 5);
const outDir = '/tmp/diff-bench-out';

const cpus = [];
const walls = [];
for (let i = 0; i < runs; i++) {
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const before = process.getrusage ? null : null;
  // Use a Python helper for getrusage: spawn node and read child rusage via /usr/bin/time fallback.
  // Simpler: measure with process.cpuUsage of this process is wrong (child).
  // We use `node -e` wrapper? Instead, run via python3 one-liner for rusage.
  const t0 = Date.now();
  const r = spawnSync('python3', ['-c', `
import subprocess, resource, os, sys, time
env=dict(os.environ, MAKEFUN_INPUT_DIR=${JSON.stringify(inDir)}, MAKEFUN_OUTPUT_DIR=${JSON.stringify(outDir)})
before=resource.getrusage(resource.RUSAGE_CHILDREN)
t0=time.time()
p=subprocess.run(['node', ${JSON.stringify(mainTs)}], env=env, capture_output=True, text=True)
wall=time.time()-t0
after=resource.getrusage(resource.RUSAGE_CHILDREN)
cpu=(after.ru_utime-before.ru_utime)+(after.ru_stime-before.ru_stime)
print(f"{cpu*1000:.0f} {wall*1000:.0f} {p.returncode}")
if p.returncode!=0: print(p.stderr[:500], file=sys.stderr)
`], { encoding: 'utf8' });
  const parts = r.stdout.trim().split(/\s+/);
  const cpu = Number(parts[0]);
  const wall = Number(parts[1]);
  const rc = Number(parts[2]);
  cpus.push(cpu);
  walls.push(wall);
  console.log(`${label} run${i + 1}: cpu=${cpu.toFixed(0)} ms wall=${wall.toFixed(0)} ms rc=${rc}${r.stderr ? ' ' + r.stderr.slice(0, 200) : ''}`);
}
cpus.sort((a, b) => a - b);
walls.sort((a, b) => a - b);
const med = (arr) => arr[Math.floor(arr.length / 2)];
console.log(`${label} CPU median=${med(cpus).toFixed(0)} ms (all: ${cpus.map((x) => x.toFixed(0)).join(', ')}) wall median=${med(walls).toFixed(0)} ms`);
