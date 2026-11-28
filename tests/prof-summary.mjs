// Summarize a node --cpu-prof profile: self-time per function.
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const byId = new Map(p.nodes.map((n) => [n.id, n]));
const self = new Map();
let total = 0;
for (const n of p.nodes) {
  total += n.hitCount;
  const f = n.callFrame;
  const key = `${f.functionName || '(anon)'} @${(f.url || '').split('/').pop()}:${f.lineNumber}`;
  self.set(key, (self.get(key) || 0) + n.hitCount);
}
const arr = [...self.entries()].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
console.log('total samples', total);
for (const a of arr.slice(0, 25)) console.log(a.v, a.k);
