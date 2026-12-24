// Algorithms 7 and 8. Intervals here are half open. The left array comes
// from prepare in ../validate-structure.mjs. All starts are zero-based.
import assert from 'node:assert/strict';
import {smallCover} from '../validate-structure.mjs';

// Construct exactly the starts belonging to a maximum packing, in rank
// order. A row is sorted by start. Only the exact regret solver keeps arcs.
function ranks({n,m,left},K) {
  const F=new Int32Array(n+1),G=new Int32Array(n+1);
  for(let t=1;t<=n;t++)
    F[t]=t-left[t]===m ? F[t-m]+1 : F[t-1];
  for(let i=n-1;i>=0;i--)
    G[i]=i+m<=n && left[i+m]===i ? G[i+m]+1 : G[i+1];
  assert.equal(F[n],K);
  const layers=Array.from({length:K+2},()=>[]);
  layers[0].push({end:0,H:0});
  for(let i=0;i+m<=n;i++) {
    if(left[i+m]===i && F[i]+1+G[i+m]===K)
      layers[F[i]+1].push({start:i,end:i+m,H:-1});
  }
  layers[K+1].push({start:n,H:-1});
  return layers;
}

// One monotone deque for each origin and price. All compatible next starts
// read the SAME row. Do not clear n cells at each origin or each charge.
function outgoing(p,u,next,work,keep) {
  const {m,left}=p, {row,deque}=work, a=u.end;
  const edges=[];
  for(const v of next) if(a<=v.start) {
    edges.push({v,total:0,w:keep?new Int32Array(m-2):null});
  }
  assert.ok(edges.length);
  const b=edges.at(-1).v.start;
  // A charge at least the whole gap length cannot give positive reward.
  for(let z=1;z<=m-2 && z<b-a;z++) {
    let front=0,back=0;
    row[a]=0;
    for(let t=a+1;t<=b;t++) {
      const i=t-1,lo=Math.max(a,left[t],t-m+1);
      while(front<back && row[deque[back-1]]-deque[back-1]<=row[i]-i) --back;
      deque[back++]=i;
      while(front<back && deque[front]<lo) ++front;
      row[t]=row[i];
      if(front<back) {
        const j=deque[front];
        row[t]=Math.max(row[t],row[j]+t-j-z);
      }
    }
    for(const e of edges) {
      const w=row[e.v.start];
      e.total+=w;
      if(keep) e.w[z-1]=w;
    }
    if(!row[b]) break;
  }
  return edges;
}

function build(p,K,keep) {
  const layers=ranks(p,K);
  const work={row:new Int32Array(p.n+1),deque:new Int32Array(p.n)};
  for(let j=0;j<=K;j++) for(const u of layers[j]) {
    const edges=outgoing(p,u,layers[j+1],work,keep);
    if(keep) u.edges=edges;
    // Equal labels retain the earliest immediate predecessor.
    for(const {v,total} of edges) if(u.H+total>v.H) {
      v.H=u.H+total;
      v.prev=u;
    }
  }
  return layers;
}

// Algorithm 7. One scalar per vertex and one outgoing list at a time.
export function bestPacking(p,K) {
  const layers=build(p,K,false);
  const sink=layers.at(-1)[0],starts=[];
  for(let x=sink.prev;x.prev;x=x.prev) starts.push(x.start);
  assert.equal(starts.length,K);
  return {H:sink.H,starts:starts.reverse(),multiple:layers.some(a=>a.length>1)};
}

// Compute best rewards to the sink, then replace arc rewards with losses.
function priceDeficits(layers,d) {
  layers.at(-1)[0].pot=new Int32Array(d);
  for(let j=layers.length-2;j>=0;j--) for(const u of layers[j]) {
    u.pot=new Int32Array(d);
    for(const {v,w} of u.edges) for(let k=0;k<d;k++)
      u.pot[k]=Math.max(u.pot[k],w[k]+v.pot[k]);
    for(const {v,w} of u.edges) for(let k=0;k<d;k++) {
      w[k]=u.pot[k]-w[k]-v.pot[k];
      assert.ok(w[k]>=0);
    }
  }
}

// A lazily allocated (d-1)-dimensional table. A leaf stores only the
// minimum last coordinate and a link to its attaining predecessor.
// Nested arrays avoid encoding an exponential index in one JS number.
function offer(root,x,last,prev,vertex) {
  let node=root;
  for(let k=0;k<x.length;k++) node=(node[x[k]] ??= []);
  const fresh=node.label===undefined;
  if(fresh || last<node.label.last) node.label={last,prev,vertex};
  return fresh;
}
function entries(root,x,visit,k=0) {
  if(k===x.length) {
    if(root.label) visit(root.label);
    return;
  }
  for(let a=0;a<root.length;a++) if(root[a]) {
    x[k]=a;
    entries(root[a],x,visit,k+1);
  }
}

// Optional measurement limit for the large-recipe study only. A stopped
// search returns a distinct status, never a decision about feasibility.
function bounded(layers,d,r,audit,budget) {
  const src=layers[0][0],sink=layers.at(-1)[0];
  for(const layer of layers) for(const u of layer) u.table=[];
  const x=new Int32Array(d-1),y=new Int32Array(d-1);
  offer(src.table,x,0,null,src);
  const pass=budget?{r,keys:1}:null; // include the source
  if(budget) budget.passes.push(pass);
  for(let j=0;j<layers.length-1;j++) for(const u of layers[j]) {
    entries(u.table,x,label=>{
      if(pass && pass.keys>budget.limit) return;
      edges: for(const {v,w} of u.edges) {
        const last=label.last+w[d-1];
        if(last>r) continue;
        for(let k=0;k<d-1;k++) {
          y[k]=x[k]+w[k];
          if(y[k]>r) continue edges;
        }
        if(offer(v.table,y,last,label,v) && pass && ++pass.keys>budget.limit) return;
      }
    });
    if(pass && pass.keys>budget.limit) return {limited:true};
  }
  let winner=null,rho=Infinity;
  entries(sink.table,x,label=>{
    let worst=label.last;
    for(const a of x) worst=Math.max(worst,a);
    if(worst<rho) {rho=worst;winner=label;}
  });
  // Optional recount outside the timing experiment. One occupied key
  // retains one label and its trace. Failed attempts are discarded.
  if(audit) {
    let total=0,largest=0;
    for(const layer of layers) for(const u of layer) {
      let used=0;
      entries(u.table,x,()=>{used++;});
      total+=used;
      largest=Math.max(largest,used);
    }
    audit.push({r,total,largest});
  }
  if(!winner) return null;
  const starts=[];
  for(let h=winner.prev;h.prev;h=h.prev) starts.push(h.vertex.start);
  return {rho,starts:starts.reverse()};
}

// K is the known maximum count. Pass a nonnegative integer tolerance for
// a single bounded search (null if infeasible), or omit it for minimization.
export function minimaxPacking(p,K,tolerance=undefined,metrics=undefined) {
  const {n,m}=p;
  if(tolerance!==undefined) assert.ok(Number.isSafeInteger(tolerance)&&tolerance>=0);
  if(!K) return {rho:0,starts:[]};
  if(m<=4) {
    const plan=smallCover(p)(0);
    assert.equal(plan.K,K);
    return {rho:0,starts:plan.complete.map(x=>x[0])};
  }
  const layers=build(p,K,true),d=m-2;
  if(metrics) metrics.built=process.hrtime.bigint();
  priceDeficits(layers,d);
  if(metrics) metrics.priced=process.hrtime.bigint();
  if(tolerance!==undefined) return bounded(layers,d,Math.min(n,tolerance),metrics?.audit,metrics?.budget);
  for(let r=0;;r=Math.min(n,Math.max(1,2*r))) {
    const answer=bounded(layers,d,r,metrics?.audit,metrics?.budget);
    if(answer) return answer;
    assert.ok(r<n);
  }
}

// Evaluate a single packing without computing any capacity profile.
// The graph has just one path and each gap contributes once per charge.
export function fixedCharges(p,starts) {
  const {n,m}=p, scores=new Int32Array(m-2);
  const work={row:new Int32Array(n+1),deque:new Int32Array(n)};
  let end=0;
  for(let j=0;j<=starts.length;j++) {
    const start=starts[j]??n;
    if(end<start) {
      const [{w}]=outgoing(p,{end},[{start}],work,true);
      for(let z=0;z<w.length;z++) scores[z]+=w[z];
    }
    end=start+m;
  }
  return scores;
}

// Sensitivity to tie-breaking. Every retained arc extends to an
// H-optimal suffix. A path from the source is retained iff it maximizes H.
// The specified H packing itself supplies a feasible regret ceiling.
export function bestHTie(p,K,ceiling) {
  if(!K) return {rho:0,starts:[]};
  const layers=build(p,K,true);
  // Use unrestricted charge benchmarks before removing edges.
  priceDeficits(layers,p.m-2);
  layers.at(-1)[0].suffix=0;
  for(let j=layers.length-2;j>=0;j--) for(const u of layers[j]) {
    u.suffix=Math.max(...u.edges.map(e=>e.total+e.v.suffix));
    u.edges=u.edges.filter(e=>e.total+e.v.suffix===u.suffix);
  }
  assert.equal(layers[0][0].suffix,layers.at(-1)[0].H);
  return bounded(layers,p.m-2,ceiling);
}

// Score four packing paths against a single set of arc losses. Reusing
// the graph avoids a separate charge DP per policy. The last path uses
// the very same deterministic H traceback as bestPacking.
export function sharedChoice(p,E,R,A) {
  const K=E.length,d=p.m-2,layers=build(p,K,true);
  const F=[];
  for(let x=layers.at(-1)[0].prev;x.prev;x=x.prev) F.push(x.start);
  const choices=[E,R,A,F.reverse()];
  priceDeficits(layers,d);
  const losses=choices.map(starts=>{
    const c=new Int32Array(d);
    let u=layers[0][0];
    for(let j=0;j<=K;j++) {
      const next=starts[j]??p.n;
      const e=u.edges.find(edge=>edge.v.start===next);
      for(let k=0;k<d;k++) c[k]+=e.w[k];
      u=e.v;
    }
    return Math.max(...c);
  });
  const rho=Math.min(...losses),index=losses.indexOf(rho);
  return {starts:choices[index],rho,losses,index};
}
