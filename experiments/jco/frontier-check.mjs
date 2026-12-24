// Recompute each original joint profile, optimum and attained regret.
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
import {conveyor,shuffle,generator} from '../inputs.mjs';
import {same,verify} from './frontier.mjs';
const dir=process.argv[2]??'run-jco';
const read=name=>readFileSync(join(dir,name));
function csv(file) {
  const [head,...lines]=read(file).toString().trim().split(/\r?\n/), keys=head.split(',');
  return lines.map(line=>{
    const cells=line.split(',');
    return Object.fromEntries(keys.map((k,i)=>[k,cells[i]]));
  });
}
function input(m,k,seed,order) {
  const P=Buffer.from(Array.from({length:m},(_,i)=>65+i%k).sort((a,b)=>a-b));
  const {grouped,global}=conveyor(P,480/m,24,seed);
  if(order==='local')return {P,T:shuffle(grouped,generator(seed+1000000),2*m)};
  if(order==='skew') {
    const js=Array.from(global.keys()).filter(j=>global[j]!==65 && global[j]!==88);
    shuffle(js,generator(seed+2000000));
    for(const j of js.slice(0,js.length/2))global[j]=65;
  }
  return {P,T:global};
}

const key=x=>x.seed+'_'+x.order;
const saved=new Map(gunzipSync(read('profiles.jsonl.gz')).toString().trim().split(/\r?\n/).map(s=>{
  const p=JSON.parse(s);return [key(p),p];
}));
const solutions=csv('minimax.csv');
assert.equal(solutions.length,7200);
assert.equal(saved.size,7200);
const out=['m,k,seed,order,K,exact,gap60,best60,runs,local,longest,maxLocal,maxFront'];
let runs=0,local=0;
for(const row of solutions) {
  const id=key(row),m=+row.m,k=+row.k,order=row.order;
  const {P,T}=input(m,k,+row.seed,order),raw=saved.get(id);
  saved.delete(id);
  const s=row.zeroBasedCompleteStarts.trim(),starts=s?s.split(/ +/).map(Number):[];
  const a=verify(T,P,starts,true);
  assert.ok(same(a.J,raw.J),id);
  assert.equal(a.exact,+row.exact,id);
  // The memoized path is used on the long runs in the separator study.
  assert.deepEqual(verify(T,P,starts),{...a,local:0,maxLocal:0},id);
  out.push([m,k,row.seed,order,starts.length,a.exact,a.gap60,a.best60,a.runs,
    a.local,a.longest,a.maxLocal,a.maxFront].join(','));
  runs+=a.runs;
  local+=a.local;
}
assert.equal(saved.size,0);
writeFileSync(join(dir,'frontier-check.csv'),out.join('\n')+'\n');
console.log('Verified',solutions.length,'profiles, optima and witnesses by both methods.',
  runs,'runs and',local,'local maximum packings.');
