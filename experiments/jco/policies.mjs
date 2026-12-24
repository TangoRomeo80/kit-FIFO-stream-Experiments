// Pre-capacity decisions. No method receives a realized tray count, a
// stored capacity profile, a list of complete blocks or a prebuilt graph.
import assert from 'node:assert/strict';
import {prepare} from '../validate-structure.mjs';
import {mixed} from '../inputs.mjs';
import {bestCover,jointScore,recipe,streams} from './profiles.mjs';
import {bestPacking,fixedCharges,minimaxPacking,sharedChoice} from './advance.mjs';

const clock=process.hrtime.bigint;
export const methods=['early','cover','H','bounds','four','flex','shared','exact'];
export const sizes=[5,6,8,12,16];
export function input(m,k,n,seed,order) {
  const P=recipe(m,k);
  const T=order==='copies' ? Buffer.from(Array((n+1)/18).fill('AABAABBABBAABBABA').join('X'))
          : order==='long' ? mixed(P,n/m,seed) : streams(P,seed)[order];
  assert.equal(T.length,n);
  return {T,P};
}
function pack({n,m,left},reverse=false) {
  const a=[];
  if(reverse) {
    for(let i=n-m;i>=0;) {
      if(left[i+m]===i) {a.push(i);i-=m;} else i--;
    }
    return a.reverse();
  }
  for(let i=0;i+m<=n;) {
    if(left[i+m]===i) {a.push(i);i+=m;} else i++;
  }
  return a;
}
export function loss(benchmark,charges) {
  let r=0;
  for(let j=0;j<benchmark.length;j++) r=Math.max(r,benchmark[j]-charges[j]);
  return r;
}
function coverCharges(cover,d) {
  const scores=new Int32Array(d);
  for(const [a,b] of cover.partial)
    for(let z=1;z<=d && z<=b-a;z++) scores[z-1]+=b-a+1-z;
  return scores;
}
function choose(method,p,E,stats) {
  const K=E.length,d=p.m-2;
  if(method==='early') return {starts:E};
  if(method==='cover') {
    const C=bestCover(p),H=jointScore(p,K);
    return {starts:C.complete,score:C.H,common:+(C.H===H),cover:C};
  }
  if(!K) return {starts:E,rho:0,lower:0,delta:0,common:1};
  if(method==='exact') return minimaxPacking(p,K,undefined,stats);
  if(method==='one') return minimaxPacking(p,K,1,stats);
  if(method==='shared') {
    const A=bestCover(p).complete.map(c=>c[0]).reverse();
    return sharedChoice(p,E,pack(p,true),A);
  }
  const F=bestPacking(p,K);
  if(method==='H') return F;
  const M=new Int32Array(d),delta=jointScore(p,K,M)-F.H;
  const lower=Math.ceil(delta/d);
  if(method==='bounds') return {starts:F.starts,lower,delta,common:+(delta===0)};
  if(method!=='four' && method!=='flex') throw new Error(method);
  const C=bestCover(p),R=pack(p,true),A=C.complete.map(x=>x[0]).reverse();
  // Deterministic ties follow the historical order E, R, C, F.
  const v=[E,R,A,F.starts];
  const losses=v.map((starts,i)=>loss(M,i===2 && method==='four'
    ?coverCharges(C,d):fixedCharges(p,starts)));
  const rho=Math.min(...losses),index=losses.indexOf(rho);
  return {starts:v[index],rho,losses,index,cover:index===2 && method==='four'?C:null};
}

// The exact call records two internal clock readings, at the end of graph
// construction and after converting arc rewards to nonnegative deficits.
// Recounts are untimed. Only the large-recipe follow-up uses a live key
// counter and an explicit stopping rule inside the timed calls.
export function measure(method,T,P,audit=false,budget=undefined) {
  const stats=audit?{audit:[],budget}:{budget};
  const t=clock(),p=prepare(T,P),E=pack(p),ready=clock();
  const answer=choose(method,p,E,stats);
  const end=clock();
  const row={K:E.length,prep:Number(ready-t),ns:Number(end-t)};
  if(method==='exact'||method==='one') {
    const built=stats.built??ready,priced=stats.priced??ready;
    row.graph=Number(built-ready);
    row.deficits=Number(priced-built);
    row.search=Number(end-priced);
    assert.equal(row.prep+row.graph+row.deficits+row.search,row.ns);
  }
  return {row,answer,passes:stats.audit};
}
