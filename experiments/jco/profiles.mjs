// Exact diagnostics for complete packings and covers shared across capacities.
import assert from 'node:assert/strict';
import {generator,shuffle,conveyor} from '../inputs.mjs';
import {solve} from '../solvers.mjs';
import {prepare,smallCover,fullCover} from '../validate-structure.mjs';
import {checkPlan} from '../validate.mjs';
import {bestPacking} from './advance.mjs';

export const sizes=[4,5,6,8,12,16];
export function recipe(m,k) {
  return Buffer.from(Array.from({length:k},(_,i)=>
    String.fromCharCode(65+i).repeat(Math.floor(m/k)+(i<m%k))).join(''));
}
export function streams(P,seed) {
  const {grouped,global}=conveyor(P,480/P.length,24,seed);
  const local=shuffle(grouped.slice(),generator(seed+1000000),2*P.length);
  const skew=global.slice(), eligible=[];
  for (let j=0;j<skew.length;j++) if (skew[j]!==65 && skew[j]!==88) eligible.push(j);
  assert.equal(eligible.length%2,0);
  shuffle(eligible,generator(seed+2000000));
  for (let j=0;j<eligible.length/2;j++) skew[eligible[j]]=65;
  return {local,global,skew};
}
const choose2=x=>x*(x-1)/2;
export function concave(v) {
  for (let q=2;q<v.length;q++) if (v[q]+v[q-2]>2*v[q-1]) return false;
  return true;
}
export function same(a,b) {
  return a.length===b.length && a.every((v,i)=>v===b[i]);
}
// H(f) = sum over z=1,...,m-2 of max_q [f(q)-z*q].
function score(f,m) {
  let ans=0;
  for(let z=1;z<=m-2;z++) {
    let best=0;
    for(let q=1;q<f.length;q++) best=Math.max(best,f[q]-q*z);
    ans+=best;
  }
  return ans;
}

// One unconstrained prefix row per price. The radix n+1 places the
// complete count first. A net loss from partials is never necessary
// because all partials can be dropped. No capacity profile is used here.
export function jointScore(p,K,charges=null) {
  const {n,m,base,left}=p;
  const row=new Float64Array(n+1),deque=new Int32Array(n);
  let H=0;
  for(let z=1;z<=m-2;z++) {
    let head=0,tail=0;
    for(let t=1;t<=n;t++) {
      const i=t-1,lo=Math.max(left[t],t-m+1);
      while(head<tail && row[deque[tail-1]]-deque[tail-1]<=row[i]-i) --tail;
      deque[tail++]=i;
      while(head<tail && deque[head]<lo) ++head;
      let v=row[t-1];
      if(t-left[t]===m) v=Math.max(v,base+row[t-m]);
      if(head<tail) {
        const j=deque[head];
        v=Math.max(v,row[j]+t-j-z);
      }
      row[t]=v;
    }
    assert.equal(Math.floor(row[n]/base),K);
    if(charges) charges[z-1]=row[n]%base;
    H+=row[n]%base;
  }
  return H;
}

// Maximum score over covers. Maximize complete count first, then sum of
// choose2(length) over partial blocks. Shortest last block wins a tie.
export function bestCover(p) {
  const {n,m,T,B,left}=p;
  const K=new Int32Array(n+1), H=new Float64Array(n+1), step=new Int32Array(n+1);
  for (let t=1;t<=n;t++) {
    if (!B[T[t-1]]) {K[t]=K[t-1]; H[t]=H[t-1]; continue;}
    K[t]=-1;
    for (let i=t-1;i>=left[t];i--) {
      const d=t-i, k=K[i]+(d===m), h=H[i]+(d===m?0:choose2(d));
      if (k>K[t] || (k===K[t] && h>H[t])) {
        K[t]=k; H[t]=h; step[t]=d;
      }
    }
  }
  const lengths=new Int32Array(m), complete=[], partial=[];
  for (let t=n;t>0;) {
    const d=step[t];
    if (d===m) complete.push([t-m,t-1]);
    else if (d>0) {lengths[d]++; partial.push([t-d,t-1]);}
    t-=d||1;
  }
  const v=new Int32Array(n+1);
  let q=0;
  for(let d=m-1;d>0;d--) for(let i=0;i<lengths[d];i++) {
    v[q+1]=v[q]+d;
    q++;
  }
  v.fill(v[q],q);
  return {K:K[n],H:H[n],v,complete,partial,L:v[n]};
}


export function classify(T,P,strict=false) {
  const p=prepare(T,P), {n,m}=p;
  const cover=bestCover(p), fixed=bestPacking(p,cover.K);
  const H=jointScore(p,cover.K);
  assert.ok(cover.H<=fixed.H && fixed.H<=H);
  const noCover=cover.H<H, noPacking=fixed.H<H;
  // Compute the whole profile separately for validation and comparisons.
  const {K,u,profile:J}=solve(T,P,n,{profile:true,plan:false});
  assert.equal(cover.K,K);
  assert.equal(cover.L,u);
  const nc=!concave(J);
  assert.equal(score(J,m),H);
  assert.ok(!nc || noPacking);
  assert.equal(noCover,!same(cover.v,J));
  if(m<=4) assert.ok(!noCover);
  let F=null;
  if (strict) {
    checkPlan(T,P,n,cover);
    const marked=Uint8Array.from(T);
    for(const i of fixed.starts) marked.fill(88,i,i+m);
    const rest=solve(marked,P,n,{profile:true,plan:false});
    F=rest.profile;
    assert.equal(rest.K,0);
    assert.equal(rest.u,u);
    assert.ok(concave(F));
    assert.equal(score(F,m),fixed.H);
    assert.equal(noPacking,!same(F,J));
    assert.equal(score(cover.v,m),cover.H);
    const minimum=fullCover(p);
    assert.equal(minimum.K,K);
    assert.equal(minimum.partial.length,J.indexOf(u));
    checkPlan(T,P,n,minimum);
    if (m<=4) {
      const short=smallCover(p)(n);
      const v=Array.from(J,(_,q)=>q<=short.partial.length?0:u);
      for(let q=1;q<=short.partial.length;q++) v[q]=v[q-1]+short.partial[q-1][1]-short.partial[q-1][0]+1;
      assert.ok(same(v,J));
    }
  }
  return {K,u,H,J,F,C:cover.v,nc,noCover,noPacking,multiple:fixed.multiple,
    fixedH:fixed.H,coverH:cover.H};
}
