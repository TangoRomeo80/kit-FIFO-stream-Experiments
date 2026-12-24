// Regenerate the matched analysis and check the decisions actually timed.
// Run after sweep.mjs, decisions.mjs and verify-advance.mjs --write.
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {prepare} from '../validate-structure.mjs';
import {solve} from '../solvers.mjs';
import {bestCover} from './profiles.mjs';
import {bestPacking,bestHTie,minimaxPacking} from './advance.mjs';
import {input,measure} from './policies.mjs';
import {read,save,stress,extra} from './study-io.mjs';

const dir=process.argv[2]??'run-jco';
const data=read(dir,'batches'),decs=read(dir,'commitments'),opt=read(dir,'minimax');
const profiles=gunzipSync(readFileSync(join(dir,'profiles.jsonl.gz'))).toString().trim().split('\n');
for(const a of [data,decs,opt,profiles]) assert.equal(a.length,7200);
function mask(T,P,K,starts) {
  assert.equal(starts.length,K);
  const U=Uint8Array.from(T),sorted=Uint8Array.from(P).sort();
  let end=0;
  for(const i of starts) {
    assert.ok(i>=end && i+P.length<=U.length);
    end=i+P.length;
    assert.deepEqual(U.slice(i,end).sort(),sorted);
    U.fill(88,i,end);
  }
  return U;
}
// Verify new witnesses using positions and tray counts rather than prices.
function check(U,P,p,baseline) {
  const {K,profile:f}=solve(U,P,U.length,{profile:true,plan:false});
  assert.equal(K,0);
  assert.equal(f.at(-1),p.u);
  let rho=0,peak=0,score=0;
  for(let q=1;q<f.length;q++) {
    const j=p.J[q]??p.u,d=f[q]-f[q-1];
    assert.ok(f[q]<=j && f[q]>=(baseline?.[q]??(baseline?p.u:0)));
    assert.ok(d>=0 && (q===1 || d<=f[q-1]-f[q-2]));
    score+=d*(d-1)/2;
    rho=Math.max(rho,j-f[q]);
    peak=Math.max(peak,j-Math.max(f[q],p.E[q]??p.u,p.F[q]??p.u,p.R[q]??p.u));
  }
  return {rho,peak,score,at60:f[60]};
}
function labels(passes) {
  return {attempts:passes.length,tolerance:passes.at(-1)?.r??0,
    live:Math.max(0,...passes.map(x=>x.total)),vertex:Math.max(0,...passes.map(x=>x.largest))};
}
const out=[];
for(let i=0;i<data.length;i++) {
  const x=data[i],a=decs[i],z=opt[i],p=JSON.parse(profiles[i]);
  const {m,k,n,seed,order,K}=x;
  for(const r of [a,z,p]) assert.deepEqual([r.seed,r.order],[seed,order]);
  if(m<=4) continue;
  const {T,P}=input(m,k,n,seed,order),prepared=prepare(T,P);
  const cover=bestCover(prepared),A=cover.complete.map(c=>c[0]).reverse();
  const flex=check(mask(T,P,K,A),P,p,p.C);
  const tie=bestHTie(prepared,K,a.rhoF);
  const checked=check(mask(T,P,K,tie.starts),P,p);
  assert.equal(checked.score,x.fixedH);
  assert.equal(checked.rho,tie.rho);
  assert.ok(z.exact<=tie.rho && tie.rho<=a.rhoF);
  const {answer,passes}=measure('exact',T,P,true);
  assert.equal(answer.rho,z.exact);
  const one=minimaxPacking(prepared,K,1);
  assert.equal(one!==null,z.exact<=1);
  if(one) assert.equal(one.rho,z.exact);
  assert.equal(answer.starts.join(' '),String(z.zeroBasedCompleteStarts));
  const fixed=measure('four',T,P).answer,free=measure('flex',T,P).answer;
  if(K) {
    assert.deepEqual(fixed.losses,[a.rhoE,a.rhoR,a.rhoC,a.rhoF]);
    assert.deepEqual(free.losses,[a.rhoE,a.rhoR,flex.rho,a.rhoF]);
  }
  const shared=measure('shared',T,P).answer;
  assert.deepEqual(shared.losses,free.losses);
  assert.deepEqual(shared.starts,free.starts);
  assert.equal(fixed.rho,a.upper);
  assert.equal(free.rho,Math.min(a.rhoE,a.rhoR,flex.rho,a.rhoF));
  assert.ok(free.rho>=answer.rho && free.rho<=fixed.rho);
  const group=x.QE<=60?'full':!x.multiple?'unique':'eligible';
  const gainFlex=x.optimal-Math.max(x.best,flex.at60);
  assert.ok(gainFlex>=0 && gainFlex<=x.gain && x.gain<=x.gainE);
  if(group!=='eligible') assert.equal(x.gainE,0);
  assert.ok(flex.peak<=x.peak && flex.peak<=free.rho);
  const delta=x.H-x.fixedH;
  assert.equal(a.lower,Math.ceil(delta/(m-2)));
  assert.ok(a.lower<=z.exact && a.rhoF<=delta);
  out.push({m,k,n,seed,order,K,group,gainE:x.gainE,gainV:x.gain,gainFlex,gainA:x.optimal-flex.at60,peak:x.peak,
    peakFlex:flex.peak,delta,lower:a.lower,rhoE:a.rhoE,rhoR:a.rhoR,rhoC:a.rhoC,
    rhoA:flex.rho,rhoF:a.rhoF,rhoTie:tie.rho,four:a.upper,flex:free.rho,exact:z.exact,
    ...labels(passes),coverStarts:A.join(' '),tieStarts:tie.starts.join(' ')});
  if(out.length%1200===0) console.log('Verified',m,out.length);
}
assert.equal(out.length,6000);
save(dir,'comparison',out);

// Independent explicit-length charge DP for long inputs. Each complete
// item has profit n+1. Partial items have profit length minus charge.
function explicit(T,P) {
  const {left,m,n,base}=prepare(T,P),v=new Float64Array(n+1),M=[];
  let K;
  for(let z=1;z<=m-2;z++) {
    for(let t=1;t<=n;t++) {
      let b=v[t-1];
      for(let i=left[t];i<t;i++) b=Math.max(b,v[i]+(t-i===m?base:t-i-z));
      v[t]=b;
    }
    K??=Math.floor(v[n]/base);
    assert.equal(K,Math.floor(v[n]/base));
    M.push(v[n]%base);
  }
  return {K,M};
}
const tests=[];
for(const n of stress) for(let rep=0;rep<(n<1920?1:11);rep++) {
  const r=extra(n,rep),{T,P}=input(r.m,r.k,n,r.seed,r.order);
  const {answer,passes}=measure('exact',T,P,true);
  const {K,M}=explicit(T,P);
  const regret=starts=>{
    const f=explicit(mask(T,P,K,starts),P);
    assert.equal(f.K,0);
    return Math.max(...M.map((v,i)=>v-f.M[i]));
  };
  const rhoF=regret(bestPacking(prepare(T,P),K).starts);
  assert.equal(regret(answer.starts),answer.rho);
  assert.ok(answer.rho<=rhoF);
  if(r.order==='copies') {
    const b=(n+1)/18;
    assert.deepEqual([K,rhoF,answer.rho],[2*b,b,Math.ceil(b/2)]);
  }
  tests.push({...r,K,rhoF,exact:answer.rho,...labels(passes),starts:answer.starts.join(' ')});
}
save(dir,'stress',tests);
console.log('Checked',tests.length,'distinct stress inputs with an explicit-length recurrence.');
