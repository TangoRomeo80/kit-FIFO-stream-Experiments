// Matched changes to the number of separators. Order of all 480 usable
// positions is preserved. Keep the original observations in the comparison.
import assert from 'node:assert/strict';
import {generator,shuffle} from '../inputs.mjs';
import {solve} from '../solvers.mjs';
import {input,measure} from './policies.mjs';
import {read,save} from './study-io.mjs';
import {same,verify} from './frontier.mjs';
const dir=process.argv[2]??'run-jco';
const base=read(dir,'comparison').filter(x=>x.order==='global');
assert.equal(base.length,2000);
function designs(T,seed) {
  const pos=Array.from(T.keys()).filter(i=>T[i]===88);
  assert.equal(pos.length,24);
  const removed=new Set(shuffle(pos,generator(seed+3000000)).slice(0,12));
  const half=T.filter((_,i)=>!removed.has(i));
  const full=new Uint8Array(T.length+24);
  for(const i of shuffle(Array.from(full.keys()),generator(seed+4000000)).slice(0,24)) full[i]=88;
  let j=0;
  for(let i=0;i<full.length;i++) if(!full[i]) full[i]=T[j++];
  assert.equal(j,T.length);
  return [T.filter(c=>c!==88),half,T,full];
}
function checkWinner(T,P,K,J,z) {
  // Validate the four-candidate decision via the chosen free positions.
  const U=Uint8Array.from(T),sorted=Uint8Array.from(P).sort();
  let end=0;
  assert.equal(z.starts.length,K);
  for(const i of z.starts) {
    assert.ok(i>=end && i+P.length<=T.length);
    end=i+P.length;
    assert.deepEqual(U.slice(i,end).sort(),sorted);
    U.fill(88,i,end);
  }
  const rest=solve(U,P,T.length,{profile:true,plan:false});
  assert.equal(rest.K,0);
  assert.equal(rest.u,J.at(-1));
  assert.equal(J.reduce((r,v,q)=>Math.max(r,v-rest.profile[q]),0),z.rho);
}
const out=[];
for(const x of base) {
  const {m,k,n,seed,order}=x;
  const {T,P}=input(m,k,n,seed,order);
  const batches=designs(T,seed);
  let prev=Infinity;
  for(const t of batches) {
    const separators=t.length-480;
    assert.deepEqual(t.filter(c=>c!==88),batches[0]);
    const {answer:z,row}=measure('exact',t,P);
    const plus=measure('shared',t,P).answer;
    const other=measure('flex',t,P).answer;
    for(const field of ['rho','starts','index','losses']) assert.deepEqual(plus[field],other[field]);
    const {K,profile:J}=solve(t,P,t.length,{profile:true,plan:false});
    assert.ok(K<=prev);
    prev=K;
    assert.equal(K,row.K);
    assert.equal(J.at(-1),480-m*K);
    const early=solve(t,P,60,{greedy:true,plan:false});
    assert.equal(early.K,K);
    const independent=verify(t,P,z.starts);
    assert.ok(same(independent.J,J));
    assert.equal(independent.exact,z.rho);
    checkWinner(t,P,K,J,plus);
    const gainE=J[60]-early.L;
    assert.ok(gainE>=0 && z.rho<=plus.rho);
    if(separators===24) assert.deepEqual([K,z.rho,plus.rho,gainE],[x.K,x.exact,x.flex,x.gainE]);
    out.push({m,k,seed,separators,n:t.length,K,exact:z.rho,flex:plus.rho,joint60:J[60],
      early60:early.L,gainE,starts:z.starts.join(' '),flexStarts:plus.starts.join(' ')});
  }
  if(out.length%1600===0) console.log('Verified',out.length,'matched designs.');
}
assert.equal(out.length,8000);
save(dir,'separators',out);
