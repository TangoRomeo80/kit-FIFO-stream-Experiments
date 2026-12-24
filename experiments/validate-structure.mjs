// Reference implementations and cross-checks for Section 3.
// Run from the project root with: node experiments/validate-structure.mjs
// No files are written. The Section 4 study imports the same implementations.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {generator} from './inputs.mjs';
import {solve} from './solvers.mjs';
import {checkPlan} from './validate.mjs';

function starts(T,B) {
  const left=new Int32Array(T.length+1), count=new Int32Array(256);
  let i=0;
  for (let t=1;t<=T.length;t++) {
    const c=T[t-1];
    count[c]++;
    while (count[c]>B[c]) --count[T[i++]];
    left[t]=i;
  }
  return left;
}

function prepare(T,P) {
  const n=T.length, m=P.length, base=n+1, B=new Int32Array(256);
  // Radix n+1 encodes lexicographic pairs without changing their order.
  assert.ok(m && Number.isSafeInteger(base*base));
  for (const c of P) ++B[c];
  return {T,n,m,B,base,left:starts(T,B),right:starts(Uint8Array.from(T).reverse(),B)};
}

function trace(p,step) {
  const complete=[], partial=[];
  for (let t=p.n;t>0;) {
    const d=step[t];
    if (d) (d===p.m ? complete : partial).push([t-d,t-1]);
    t-=d||1;
  }
  return {complete:complete.reverse(),partial:partial.reverse()};
}

function plan(complete,partial) {
  return {K:complete.length,L:partial.reduce((z,[i,j])=>z+j-i+1,0),complete,partial};
}

// Algorithm 1. Keep the three coordinates separate to avoid a cubic radix.
function smallCover(p) {
  const {T,n,m,B,left,base}=p;
  assert.ok(m<=4);
  const K=new Int32Array(base), Q=new Int32Array(base), A=new Int32Array(base);
  const step=new Uint8Array(base);
  for (let t=1;t<=n;++t) {
    if (!B[T[t-1]]) {
      K[t]=K[t-1]; Q[t]=Q[t-1]; A[t]=A[t-1];
      continue;
    }
    K[t]=-1;
    for (let i=t-1;i>=left[t];--i) {
      const d=t-i, k=K[i]+(d===m), q=Q[i]+(d<m), a=A[i]+(d<m && d===3);
      if (k>K[t] || (k===K[t] && (q<Q[t] || (q===Q[t] && a>A[t])))) {
        K[t]=k; Q[t]=q; A[t]=a; step[t]=d;
      }
    }
  }
  const {complete,partial}=trace(p,step);
  const byLength=Array.from({length:m},()=>[]);
  for (const I of partial) byLength[I[1]-I[0]+1].push(I);
  const ordered=byLength.reverse().flat();
  return q=>plan(complete,ordered.slice(0,q));
}

// Algorithm 4. Every usable position must enter a block.
function fullCover(p) {
  const {T,n,m,B,left,base}=p;
  const score=new Float64Array(base), step=new Int32Array(base), deque=new Int32Array(n);
  let head=0,tail=0;
  for (let t=1;t<=n;t++) {
    while (head<tail && score[deque[tail-1]]<=score[t-1]) --tail;
    deque[tail++]=t-1;
    const lo=Math.max(left[t],t-m+1);
    while (head<tail && deque[head]<lo) ++head;
    score[t]=B[T[t-1]] ? -Infinity : score[t-1];
    if (t-left[t]===m) {
      score[t]=score[t-m]+base;
      step[t]=m;
    }
    if (head<tail && score[deque[head]]-1>score[t]) {
      score[t]=score[deque[head]]-1;
      step[t]=t-deque[head];
    }
  }
  const {complete,partial}=trace(p,step);
  assert.equal(score[n],complete.length*base-partial.length);
  return plan(complete,partial);
}

// Work on local prefix lengths. In reverse coordinates [a,b) becomes [n-b,n-a).
function values(p,a,b,h,reverse=false) {
  const {m,n,base}=p, length=b-a;
  const bound=reverse?p.right:p.left, offset=reverse?n-b:a;
  const lo=new Int32Array(length+1), deque=new Int32Array(length);
  let old=new Float64Array(length+1), row=new Float64Array(length+1);
  for (let t=1;t<=length;++t) {
    lo[t]=Math.max(0,bound[offset+t]-offset);
    old[t]=t-lo[t]===m ? base+old[t-m] : old[t-1];
  }
  for (let r=1;r<=h;++r) {
    let head=0,tail=0;
    for (let t=1;t<=length;++t) {
      const i=t-1;
      while (head<tail && old[deque[tail-1]]-deque[tail-1]<=old[i]-i) --tail;
      deque[tail++]=i;
      while (head<tail && deque[head]<Math.max(lo[t],t-m+1)) ++head;
      let v=row[t-1];
      if (t-lo[t]===m) v=Math.max(v,base+row[t-m]);
      if (head<tail) v=Math.max(v,t+old[deque[head]]-deque[head]);
      row[t]=v;
    }
    [row,old]=[old,row];
  }
  return old;
}

// Only an index escapes this function. Its rows are never kept on the stack.
function split(p,a,b,h1,h2) {
  const f=values(p,a,b,h1), g=values(p,a,b,h2,true);
  let s=a, best=-1;
  for (let t=a;t<=b;t++) {
    const v=f[t-a]+g[b-t];
    if (v>best) {s=t; best=v;}
  }
  return s;
}

// Algorithm 5. The h=1 base case uses Algorithm 2 on clipped windows.
function recover(p,q) {
  const {n,m,left}=p, complete=[],partial=[];
  function pack(a,b) {
    for (let t=a+m;t<=b;++t) {
      if (t-left[t]===m) {
        complete.push([t-m,t-1]);
        t+=m-1;
      }
    }
  }
  function visit(a,b,h) {
    if (a===b) return;
    if (!h) return pack(a,b);
    if (h===1) {
      const f=values(p,a,b,0), g=values(p,a,b,0,true);
      let first=a, l=a, r=a;
      for (let t=a+1;t<=b;++t) {
        if (f[t-a]>f[t-a-1]) first=t;
        const i=Math.max(first,left[t]);
        if (f[t-a]+g[b-t]===f[b-a] && t-i>r-l) {l=i; r=t;}
      }
      pack(a,l);
      if (l<r) partial.push([l,r-1]);
      return pack(r,b);
    }
    const h1=Math.floor(h/2), s=split(p,a,b,h1,h-h1);
    visit(a,s,h1);
    visit(s,b,h-h1);
  }
  visit(0,n,Math.min(q,n));
  return plan(complete,partial);
}

export {prepare,smallCover,fullCover,recover};

function test() {
  let cases=0, queries=0, small=0;
  function compare(T,P,caps) {
    const p=prepare(T,P), cover=fullCover(p);
    const {K,u,profile}=solve(T,P,T.length,{profile:true,plan:false});
    const Q=profile.indexOf(u);
    assert.ok(Q>=0);
    assert.equal(cover.K,K);
    assert.equal(cover.L,u);
    assert.equal(cover.partial.length,Q);
    checkPlan(T,P,Q,cover);
    const select=P.length<=4?smallCover(p):null;
    for (const q of caps) {
      const check=r=>{
        checkPlan(T,P,q,r);
        assert.equal(r.K,K);
        assert.equal(r.L,profile[Math.min(q,T.length)]);
      };
      check(recover(p,q));
      if (select) {
        const result=select(q);
        check(result);
        assert.equal(result.partial.length,Math.min(q,Q));
        ++small;
      }
      ++queries;
    }
    ++cases;
  }
  for (const recipe of ['A','AA','AB','ABC','AAAA','AAAB','AABB','AABC','ABCD','AAABB']) {
    const P=Buffer.from(recipe);
    function walk(s) {
      compare(Buffer.from(s),P,Array.from({length:s.length+2},(_,i)=>i));
      if (s.length<5) for (const c of 'ABCDX') walk(s+c);
    }
    walk('');
  }
  compare(Buffer.from('AABAABBABBAABBABA'),Buffer.from('AAABB'),[0,1,2,3,7,18]);
  for (const [s,r] of [['AAAAXXXXX','AAAA'],['XXXXAAAAA','AAAA'],['AAABCA','AABC'],
    ['AABACBAB','AABC'],['XXXXXXXX','ABC'],['ABCABCABC','ABC']]) {
    compare(Buffer.from(s),Buffer.from(r),[0,1,2,3,4,7,20]);
  }
  const rand=generator(412197);
  for (let k=0;k<1500;++k) {
    const types=1+rand(6), length=1+rand(15);
    const P=Uint8Array.from({length},()=>rand(types));
    const T=Uint8Array.from({length:rand(91)},()=>rand(types+k%2));
    compare(T,P,[0,1,2,3,4+rand(11),T.length+1]);
  }
  console.log('Section 3 checks passed', {batches:cases,minimumCovers:cases,
    reconstructedPlans:queries,shortRecipePlans:small});
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) test();
