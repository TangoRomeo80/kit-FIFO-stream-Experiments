import assert from 'node:assert/strict';
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {solve} from '../solvers.mjs';
import {classify,same,sizes} from './profiles.mjs';

const out=process.argv[2]??'run-jco';
mkdirSync(out,{recursive:true});
function write(name,lines) {
  writeFileSync(join(out,name+'.csv'),lines.map(l=>l.join(',')).join('\n')+'\n');
}

// Independent check on binary words. Enumerate all partitions into feasible
// blocks. Group them by the actual complete starts. Compare the entire
// envelope with every fixed packing and every individual cover directly.
function enumerate(T,P,r) {
  const n=T.length,m=P.length, groups=new Map(),d=[],starts=[];
  let K=-1;
  function walk(i) {
    if(i===n) {
      if(starts.length<K) return;
      if(starts.length>K) {groups.clear();K=starts.length;}
      const key=starts.join('.');
      if (!groups.has(key)) groups.set(key,{v:new Int32Array(n+1),common:false});
      const g=groups.get(key), a=d.slice().sort((x,y)=>y-x);
      let total=0, common=true;
      for(let q=1;q<=n;q++) {
        total+=a[q-1]||0;
        if(total>g.v[q]) g.v[q]=total;
        if(r.J[q]!==total) common=false;
      }
      g.common ||= common;
      return;
    }
    const bag=Array.from(P);
    for(let j=i;j<n;j++) {
      const x=bag.indexOf(T[j]);
      if(x<0) break;
      bag.splice(x,1);
      if(!bag.length) {starts.push(i);walk(j+1);starts.pop();}
      else {d.push(j-i+1);walk(j+1);d.pop();}
    }
  }
  walk(0);
  const vs=[...groups.values()];
  assert.equal(K,r.K);
  assert.equal(groups.size>1,r.multiple);
  assert.equal(!vs.some(g=>g.common),r.noCover);
  assert.equal(!vs.some(g=>same(g.v,r.J)),r.noPacking);
  for(let q=0;q<=n;q++) assert.equal(r.J[q],Math.max(...vs.map(g=>g.v[q])));
  return groups;
}
function word(n,i) {
  const a=Buffer.alloc(n);
  for(let j=n-1;j>=0;--j) {a[j]=65+(i&1); i>>=1;}
  return a;
}
const rows=[['recipe','m','n','words','multiple','noCover','noPacking','nonconcave','noComplete']];
const examples=[['recipe','event','word','K','u','profile']];
let checks=0;
for(const m of [4,5,6,8]) for(let b=1;b<=Math.floor(m/2);++b) {
  const P=Buffer.from('A'.repeat(m-b)+'B'.repeat(b));
  for(let n=0;n<=10;n++) for(let i=0;i<2**n;i++) {
    const T=word(n,i);
    enumerate(T,P,classify(T,P));
    ++checks;
  }
  const count={multiple:0,noCover:0,noPacking:0,nc:0,zero:0};
  const seen=new Set();
  for (let i=0;i<2**17;i++) {
    const T=word(17,i), r=classify(T,P);
    if(!r.K) count.zero++;
    for(const k of ['multiple','noCover','noPacking','nc']) count[k]+=Number(r[k]);
    for(const [name,flag] of [['coverOnly',r.noCover&&!r.noPacking],
      ['packingConcave',r.noPacking&&!r.nc],['nonconcave',r.nc]]) {
      if (flag && !seen.has(name)) {
        enumerate(T,P,r);
        seen.add(name);
        examples.push([P.toString(),name,T.toString(),r.K,r.u,r.J.slice(0,r.J.indexOf(r.u)+1).join(' ')]);
      }
    }
  }
  console.log(P.toString(),JSON.stringify(count));
  rows.push([P.toString(),m,17,2**17,...Object.values(count)]);
}
const witness=Buffer.from('AABAABBABBAABBABA'), P=Buffer.from('AAABB');
const r=classify(witness,P,true);
enumerate(witness,P,r);
assert.deepEqual([...r.J.slice(0,4)],[0,4,5,7]);
console.log('Direct enumeration through length ten',checks);
write('census',rows);
write('witnesses',examples);
const sharp=[['m','q','n','K','earliest','joint']];
for(const m of sizes) for(const q of [1,2,5]) {
  const p=Buffer.from('A'.repeat(m-1)+'B');
  const t=Buffer.from(Array(q).fill(('A'.repeat(m)+'B').repeat(m-2)+'A').join('X'));
  const j=solve(t,p,q),g=solve(t,p,q,{greedy:true});
  assert.deepEqual([g.K,j.K,g.L,j.L],[q*(m-2),q*(m-2),q,q*(m-1)]);
  sharp.push([m,q,t.length,j.K,g.L,j.L]);
}
write('sharp',sharp);

// Matched examples selected after the census. Independently enumerate
// the fixed-packing optima and verify the common profile and both tests.
const matched=[['word','start','K','commonCover','commonPacking','fixedProfile','jointProfile']];
for (const [i,suffix] of ['ABB','BAB','BBA'].entries()) {
  const T=Buffer.from('AAAAAAABAABBAB'+suffix);
  const r=classify(T,P,true), groups=enumerate(T,P,r);
  assert.deepEqual([...groups.keys()].sort(),['6','8']);
  assert.deepEqual([r.K,r.u,r.noCover,r.noPacking],[1,12,i>0,i===2]);
  const J=[0,4,7,10,12,12];
  assert.deepEqual([...r.J.slice(0,6)],J);
  for (const start of ['6','8']) {
    const g=groups.get(start);
    const v=start==='8'?[0,4,7,10,11,12]:i===2?[0,3,6,9,12,12]:J;
    assert.deepEqual([...g.v.slice(0,6)],v);
    assert.equal(g.common,start==='6' && i===0);
    matched.push([T.toString(),start,r.K,+!r.noCover,+!r.noPacking,v.join(' '),J.join(' ')]);
  }
}
write('matched',matched);
