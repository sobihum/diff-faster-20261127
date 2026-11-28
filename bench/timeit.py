import subprocess, resource, time, sys, os, json
# usage: timeit.py <label> <input_dir> <runs>
label, indir, runs = sys.argv[1], sys.argv[2], int(sys.argv[3])
KIT='/home/hatch/workspace/diff-faster-20261127-kit/diff-speed-01-run-20261126-kit'
env=dict(os.environ, MAKEFUN_INPUT_DIR=indir, MAKEFUN_OUTPUT_DIR=os.path.join(os.getcwd(),'base-out'))
res=[]
for i in range(runs):
    subprocess.run(['rm','-rf','base-out']); os.makedirs('base-out', exist_ok=True)
    before=resource.getrusage(resource.RUSAGE_CHILDREN)
    t0=time.time()
    p=subprocess.run(['node', KIT+'/baselines/makefun-diff/main.ts'], env=env, capture_output=True, text=True)
    wall=time.time()-t0
    after=resource.getrusage(resource.RUSAGE_CHILDREN)
    cpu=(after.ru_utime-before.ru_utime)+(after.ru_stime-before.ru_stime)
    res.append((cpu,wall,p.returncode))
    print(f"{label} run{i+1}: cpu={cpu*1000:.0f} ms wall={wall*1000:.0f} ms rc={p.returncode} {p.stderr[:200]}")
cpus=sorted(r[0] for r in res); walls=sorted(r[1] for r in res)
print(f"{label} CPU median={cpus[len(cpus)//2]*1000:.0f} ms  wall median={walls[len(walls)//2]*1000:.0f} ms")
