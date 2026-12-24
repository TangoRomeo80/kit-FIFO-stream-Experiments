// Untimed cross-check for large recipes. Explicit interval lengths give
// the benchmark at each prefix and charge. At a given prefix, branch on
// its LAST complete block and keep every nondominated achievable vector
// within r of the prefix benchmarks. If any deficit exceeds r, replacing
// that prefix at its offending charge shows that no completion with the
// following complete block fixed can meet r. At b=n there is no extension.
// No rank graph, reduced arc costs, sparse table keys or doubling here.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {read,save} from './study-io.mjs';
import {schedule,limit,rounds,shuffleSeed,heapMiB} from './scale.mjs';
import {input,measure} from './policies.mjs';

function checker(T,P) {
  const n=T.length,m=P.length,d=m-2,base=n+1;
  const budget=new Int32Array(256),width=new Int32Array(n+1);
  for(const c of P) ++budget[c];
  for(let b=1;b<=n;b++) {
    const available=budget.slice();
    for(let i=b-1;i>=0 && --available[T[i]]>=0;i--) ++width[b];
  }
  // Radix n+1 is larger than the secondary objective at any prefix.
  const K=new Int32Array(n+1);
  const opt=Array.from({length:d},(_,j)=>{
    const f=new Int32Array(n+1);
    for(let b=1;b<=n;b++) {
      let v=f[b-1];
      for(let l=1;l<=width[b];l++)
        v=Math.max(v,f[b-l]+(l===m?base:l-j-1));
      f[b]=v;
      const k=Math.floor(v/base);
      if(!j) K[b]=k;
      else assert.equal(k,K[b]);
    }
    return f.map(v=>v%base);
  });
  const row=new Int32Array(n+1);
  // No complete block may be added to a free gap of a maximum packing.
  function gap(a,b) {
    const g=new Int32Array(d);
    for(let j=0;j<d;j++) {
      row[a]=0;
      for(let t=a+1;t<=b;t++) {
        const end=Math.min(width[t],t-a);
        assert.ok(end<m);
        row[t]=row[t-1];
        for(let l=j+2;l<=end;l++) row[t]=Math.max(row[t],row[t-l]+l-j-1);
      }
      g[j]=row[b];
    }
    return g;
  }
  function loss(starts) {
    assert.equal(K[n],starts.length);
    let end=0;
    const v=new Int32Array(d);
    for(const t of [...starts,n]) {
      assert.ok(Number.isInteger(t) && t>=end && t<=n);
      if(t!==n) assert.equal(width[t+m],m);
      const g=gap(end,t);
      for(let j=0;j<d;j++) v[j]+=g[j];
      end=t+m;
    }
    return Math.max(...opt.map((f,j)=>f[n]-v[j]));
  }
  function bestWithin(r) {
    const memo=new Map();
    function prefix(b) {
      if(memo.has(b)) return memo.get(b);
      const list=[];
      memo.set(b,list);
      if(!K[b]) list.push(gap(0,b));
      else for(let i=b-m;i>=0 && K[i]>=K[b]-1;i--) {
        if(width[i+m]!==m || K[i]+1!==K[b]) continue;
        const prior=prefix(i);
        if(!prior.length) continue;
        const g=gap(i+m,b);
        candidates: for(const p of prior) {
          const v=new Int32Array(d);
          for(let j=0;j<d;j++) {
            v[j]=p[j]+g[j];
            if(opt[j][b]-v[j]>r) continue candidates;
          }
          for(let h=list.length-1;h>=0;--h) {
            const w=list[h];
            if(w.every((x,j)=>x>=v[j])) continue candidates;
            if(v.every((x,j)=>x>=w[j])) list.splice(h,1);
          }
          list.push(v);
        }
      }
      return list;
    }
    return prefix(n).reduce((z,v)=>Math.min(z,Math.max(...opt.map((f,j)=>f[n]-v[j]))),Infinity);
  }
  return {K:K[n],loss,bestWithin};
}
const dir=process.argv[2]??'run-jco';
const machine=JSON.parse(readFileSync(join(dir,'scale-machine.json'),'utf8'));
for(const [key,v] of Object.entries({limit,rounds,shuffleSeed,heapMiB,warmCalls:60,callsPerWorker:1}))
  assert.equal(machine[key],v);
const rows=read(dir,'scale-times'),plan=schedule(),groups=new Map();
assert.equal(rows.length,plan.length);
function parse(x) {return x===''?[]:String(x).split(' ').map(Number);}
function steps(x) {return x.passes?x.passes.split(' ').map(s=>s.split('=').map(Number)):[];}
for(const [id,x] of rows.entries()) {
  for(const [field,value] of Object.entries({id,...plan[id]})) assert.equal(x[field],value);
  assert.ok(x.rssKiB>=x.warmKiB && x.warmKiB>0 && x.warmNs>0 && x.prep>0 &&
    x.ns>=x.prep && x.wallNs>x.warmNs+x.ns);
  assert.ok(['solved','infeasible','limit'].includes(x.status));
  assert.equal(x.status==='solved',Number.isInteger(x.rho));
  if(x.status!=='solved') assert.equal(x.starts,'');
  const a=steps(x);
  if(x.method==='shared') {
    assert.equal(a.length,0);
    assert.equal(x.status,'solved');
  } else {
    assert.ok(x.K>0);
    assert.equal(x.ns,x.prep+x.graph+x.deficits+x.search);
    assert.ok(a.length>0);
    for(const [j,[r,count]] of a.entries()) {
      assert.equal(r,x.method==='one'?1:j===0?0:2**(j-1));
      assert.ok(count>=1 && count<=limit+1);
      assert.equal(count>limit,x.status==='limit' && j===a.length-1);
    }
    if(x.method==='one') assert.equal(a.length,1);
    else if(x.status==='solved') assert.equal(a.at(-1)[0],x.rho===0?0:2**Math.ceil(Math.log2(x.rho)));
  }
  const key=[x.m,x.k,x.n,x.seed].join('-');
  if(!groups.has(key)) groups.set(key,{});
  const group=groups.get(key);
  assert.ok(!group[x.method]);
  group[x.method]=x;
}
assert.equal(groups.size,176);
const checked=[];
for(const {one,shared,exact} of groups.values()) {
  const {m,k,n,seed,rep}=exact;
  const {T,P}=input(m,k,n,seed,'long'),z=checker(T,P);
  const flex=measure('flex',T,P).answer,lower=measure('bounds',T,P).answer.lower;
  for(const x of [shared,one,exact]) {
    assert.equal(x.K,z.K);
    if(x.status==='solved') assert.equal(x.rho,z.loss(parse(x.starts)));
  }
  assert.equal(shared.rho,flex.rho);
  assert.deepEqual(parse(shared.starts),flex.starts);
  const a=steps(exact),solved=exact.status==='solved';
  assert.ok(solved || exact.status==='limit');
  assert.notEqual(one.status,'limit');
  const replay=measure('one',T,P,true);
  assert.equal(replay.passes[0].total,steps(one)[0][1]);
  if(a.length>=2) assert.equal(a[1][1],steps(one)[0][1]);
  // For a stopped call verify the last completed negative pass, not
  // the interrupted one. For a completed call verify optimality.
  const bound=solved?Math.max(1,exact.rho):a.at(-2)[0];
  assert.ok(bound>=1);
  const best=z.bestWithin(bound);
  assert.equal(best,solved?exact.rho:Infinity);
  assert.equal(best<=1,one.status==='solved');
  if(best<=1) assert.equal(best,one.rho);
  const lo=solved?best:Math.max(lower,bound+1);
  assert.ok(lower<=lo && lo<=shared.rho);
  checked.push({m,k,n,seed,rep,K:z.K,lower,flex:shared.rho,withinOne:+(best<=1),
    status:exact.status,exact:exact.rho,verifiedThrough:bound,lo,hi:solved?best:shared.rho,
    lastTolerance:a.at(-1)[0],peakKeys:Math.max(...a.map(p=>p[1])),oneKeys:steps(one)[0][1]});
}
save(dir,'scale-check',checked);
console.log('Verified all',checked.length,'long-batch tolerance decisions,',
  checked.filter(x=>x.status==='solved').length,'exact minima and all returned packings.');
