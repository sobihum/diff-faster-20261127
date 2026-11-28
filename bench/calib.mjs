// CPU calibration: raw loop speed on this VM
function bench(name, fn, n=5){const ts=[];for(let i=0;i<n;i++){const t0=process.hrtime.bigint();fn();ts.push(Number(process.hrtime.bigint()-t0)/1e6);}ts.sort((a,b)=>a-b);console.log(name,'median',ts[2].toFixed(2),'ms runs',ts.map(t=>t.toFixed(1)).join(','));}
bench('int32 add loop 10M', ()=>{let s=0;const a=new Int32Array(10_000_000);for(let i=0;i<a.length;i++)s+=a[i];return s;});
bench('string split 1MB x10', ()=>{const s='x'.repeat(1_000_000);let n=0;for(let k=0;k<10;k++)n+=s.split('\n').length;return n;});
bench('Map set 20k strings', ()=>{const m=new Map();for(let i=0;i<20000;i++)m.set('line number '+i+' with some words here',i);return m.size;});
console.log('cpus:', require('node:os').cpus().length, require('node:os').cpus()[0].model);
