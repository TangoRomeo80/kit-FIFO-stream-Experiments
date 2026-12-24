// Section 5. Reanalyse the saved capacity curves without resampling batches.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {prepare} from '../validate-structure.mjs';
import {bestPacking,minimaxPacking} from './advance.mjs';
import {solve} from '../solvers.mjs';
import {classify} from './profiles.mjs';

const dir=process.argv[2]??'run-jco';
const path=name=>join(dir,name);
const get=name=>readFileSync(path(name),'utf8').trim().split(/\r?\n/);
const save=(name,lines)=>writeFileSync(path(name),lines.join('\n')+'\n');
function readCSV(file) {
  const [head,...rows]=get(file);
  const cols=head.split(',');
  return rows.map(line=>{
    const values=line.split(',');
    assert.equal(values.length,cols.length);
    return Object.fromEntries(cols.map((c,i)=>[c,Number.isNaN(+values[i])?values[i]:+values[i]]));
  });
}
function csv(file,rows) {
  const keys=Object.keys(rows[0]);
  save(file,[keys.join(','),...rows.map(x=>keys.map(k=>x[k]).join(','))]);
}
const keys=['E','R','C','F'];  // earliest, latest, H-maximizing cover and packing
const sum=a=>a.reduce((s,x)=>s+x,0);
const count=(a,f)=>a.filter(f).length;
const mean=(a,f)=>sum(a.map(f))/a.length;
const decimal=v=>(Math.round(v*1000+1e-8)/1000).toFixed(3);
const orderStat=(a,key,target)=>a.map(x=>x[key]).sort((x,y)=>x-y)[target-1];
const tex=['% Generated from saved profiles by experiments/jco/decisions.mjs.'];
function table(name,rows) {
  tex.push('\\newcommand{\\'+name+'}{%',...rows.map(r=>r.join(' & ')+' \\\\'),'}');
}

// Integer charges at the two endpoints give equal values for all profiles.
// Omitted tails are constant, hence they cannot affect the maxima.
function prices(v,m) {
  const p=Array(m).fill(0);
  for(let q=1;q<v.length;q++) for(let z=0;z<m;z++)
    p[z]=Math.max(p[z],v[q]-q*z);
  return p;
}
function checkRegret(J,v,M,m) {
  assert.equal(v.length,J.length);
  assert.equal(v[0],0);
  assert.equal(v.at(-1),J.at(-1));
  let rho=0,last=m-1;
  for(let q=1;q<v.length;q++) {
    const d=v[q]-v[q-1];
    assert.ok(d>=0 && d<=last && v[q]<=J[q]);
    rho=Math.max(rho,J[q]-v[q]);
    last=d;
  }
  const P=prices(v,m), gap=M.map((x,z)=>x-P[z]);
  assert.equal(gap[0],0);
  assert.equal(gap[m-1],0);
  assert.ok(gap.every(x=>x>=0));
  assert.equal(rho,Math.max(...gap));
  assert.ok(rho<=sum(gap) && sum(gap)<=(m-2)*rho);
  return {rho,H:sum(P.slice(1,-1))};
}

const batches=readCSV('batches.csv');
const source=gunzipSync(readFileSync(path('profiles.jsonl.gz'))).toString().trim().split('\n');
assert.equal(batches.length,7200);
assert.equal(source.length,batches.length);
const decisions=batches.map((r,i)=>{
  const p=JSON.parse(source[i]),{m,k,recipe,seed,order,u}=r;
  assert.deepEqual([p.seed,p.order,p.u],[seed,order,u]);
  const M=prices(p.J,m);
  assert.equal(sum(M.slice(1,-1)),r.H);
  const checks=Object.fromEntries(keys.map(t=>[t,checkRegret(p.J,p[t],M,m)]));
  const {E,R,C,F}=checks;
  assert.equal(E.rho,r.peakE);
  assert.equal(C.H,r.coverH);
  assert.equal(F.H,r.fixedH);
  assert.equal(+(F.rho>0),r.noPacking);
  assert.equal(+(C.rho>0),r.noCover);
  const lower=Math.ceil((r.H-F.H)/(m-2));
  // Choose ONE candidate for the entire batch. C can be implemented by
  // fixing just its complete blocks and reoptimizing partials at each q.
  const upper=Math.min(E.rho,R.rho,C.rho,F.rho);
  const adaptive=Math.max(...p.J.map((v,q)=>v-Math.max(...keys.map(t=>p[t][q]))));
  assert.equal(adaptive,r.peak);
  assert.ok(adaptive<=upper && lower<=upper && upper<=F.rho);
  if (m===4) assert.equal(upper,0);
  const [QE,QF,Q]=['E','F','J'].map(t=>p[t].indexOf(u));
  assert.ok(Q>=0 && Q<=QF && Q<=QE);
  assert.deepEqual([QE,Q],[r.QE,r.Q]);
  assert.deepEqual([QE<=60,QF<=60,Q<=60],[r.early===u,r.fixed===u,r.optimal===u]);
  assert.ok(r.early<=r.optimal && r.optimal<=r.bound);
  for(const t of ['E','F','J']) {
    const first=p[t].indexOf(u);
    for(let q=0;q<p[t].length;q++) {
      assert.equal(q>=first,p[t][q]===u);
      if(q>0 && q<=first) assert.ok(p[t][q]>p[t][q-1] && p[t][q]-p[t][q-1]<m);
    }
  }
  return {m,k,recipe,seed,order,rhoE:E.rho,rhoR:R.rho,rhoC:C.rho,rhoF:F.rho,
    lower,upper,adaptive,QE,QF,Q};
});
const large=decisions.filter(r=>r.m>=5);
assert.equal(large.length,6000);
csv('commitments.csv',decisions);
function summarize(m,a) {
  const cover=count(a,x=>x.rhoC===0);
  const packingOnly=count(a,x=>x.rhoC>0 && !x.rhoF);
  const neither=count(a,x=>x.rhoF>0);
  const certified=count(a,x=>x.lower>0 && x.lower===x.upper);
  const certifiedF=count(a,x=>x.lower>0 && x.lower===x.rhoF);
  assert.equal(cover+packingOnly+neither,a.length);
  assert.equal(neither,count(a,x=>x.lower>0));
  return {m,batches:a.length,cover,packingOnly,neither,certifiedF,certified,
    unresolved:neither-certified,meanRhoE:decimal(mean(a,x=>x.rhoE)),
    meanRhoF:decimal(mean(a,x=>x.rhoF)),meanUpper:decimal(mean(a,x=>x.upper)),
    improved:count(a,x=>x.upper<x.rhoF),worstF:Math.max(...a.map(x=>x.rhoF)),
    earliestWithinOne:count(a,x=>x.rhoE<=1),withinOne:count(a,x=>x.upper<=1),
    impossibleAtOne:count(a,x=>x.lower>1),
    undecidedAtOne:count(a,x=>x.lower<=1 && x.upper>1)};
}
const sizes=[5,6,8,12,16];
const bySize=sizes.map(m=>summarize(m,large.filter(x=>x.m===m)));
bySize.push(summarize('All',large));
csv('decision-summary.csv',bySize);
table('CommitmentRows',bySize.map(x=>[x.m==='All'?'\\midrule All':x.m,x.cover,
  x.packingOnly,x.neither,x.certified,x.unresolved,x.meanRhoE,x.meanRhoF]));
console.log('Commitment summary',bySize.at(-1));

// A 95% sample service target for each 200-batch cell. Check both
// sufficiency and minimality, including ties at the order statistic.
const cells=[];
for(const m of sizes) for(const k of [2,4]) for(const order of ['local','global','skew']) {
  const a=large.filter(x=>x.m===m && x.k===k && x.order===order);
  assert.equal(a.length,200);
  const row={m,k,recipe:a[0].recipe,order};
  for(const key of ['QE','QF','Q']) {
    const cap=orderStat(a,key,190);
    const hits=q=>count(a,x=>x[key]<=q);
    assert.ok(hits(cap)>=190 && hits(cap-1)<190);
    row[key+'60hits']=hits(60);
    row[key+'95']=cap;
    row[key+'before']=hits(cap-1);
    row[key+'at']=hits(cap);
  }
  row.saved=row.QE95-row.Q95;
  cells.push(row);
}
csv('service.csv',cells);
const globalCells=cells.filter(x=>x.order==='global');

// Reverse the scan in Figure 1. Equal scores keep the earliest immediate
// predecessor. Earliest finish then clears this batch with one fewer tray.
{
  const T=Uint8Array.from(Buffer.from('AABAABBABBAABBABA')).reverse();
  const P=Buffer.from('AAABB');
  const {K,u,J,F,multiple}=classify(T,P,true);
  const early=solve(T,P,T.length,{greedy:true,plan:true,profile:true});
  const fixed=bestPacking(prepare(T,P),K);
  assert.ok(multiple);
  assert.deepEqual(early.complete.map(([s])=>s),[2,9]);
  assert.deepEqual(fixed.starts,[5,11]);
  assert.deepEqual([u,early.profile.indexOf(u),F.indexOf(u),J.indexOf(u)],[7,3,4,3]);
}

// Figure 3. For the two global, two-type examples, count all batches
// whose full-recovery threshold is at most q. The three policy columns
// are percentages. The difference is a count on these same 200 batches.
const shown=[5,8].map(m=>{
  const a=large.filter(x=>x.m===m && x.k===2 && x.order==='global');
  const cell=globalCells.find(x=>x.m===m && x.k===2);
  assert.equal(a.length,200);
  const hits=(key,q)=>count(a,x=>x[key]<=q);
  for(const key of ['QE','QF','Q']) {
    assert.equal(hits(key,60),cell[key+'60hits']);
    assert.equal(hits(key,cell[key+'95']),cell[key+'at']);
    assert.equal(hits(key,cell[key+'95']-1),cell[key+'before']);
  }
  return q=>{
    const [e,f,j]=['QE','QF','Q'].map(key=>hits(key,q));
    // A joint plan can always use either feasible packing.
    assert.ok(e<=j && f<=j);
    return [e/2,f/2,j/2,j-f];
  };
});
const serviceCurves=['q E5 F5 J5 extra5 E8 F8 J8 extra8'];
for(let q=0;q<=102;q++) {
  const row=shown.flatMap(f=>f(q));
  // Empirical regression for the two archived samples in Figure 3 only.
  assert.ok(row[0]<=row[1] && row[4]<=row[5], 'Figure 3 sample ordering changed');
  if(q===102) assert.deepEqual(row,[100,100,100,0,100,100,100,0]);
  serviceCurves.push([q,...row].join(' '));
}
save('service-curves.dat',serviceCurves);

table('ServiceRows',sizes.map(m=>{
  const entries=globalCells.filter(x=>x.m===m);
  assert.deepEqual(entries.map(x=>x.k),[2,4]);
  return [m,...entries.flatMap(x=>[x.QE95,x.Q95,x.saved])];
}));
console.log('Global cells with equal H and joint 95% thresholds',
  count(globalCells,x=>x.QF95===x.Q95));
const eight=globalCells.find(x=>x.m===8&&x.k===2);
console.log('Eight-part, two-type global full recoveries at 60 slots',
  eight.QE60hits,eight.QF60hits,eight.Q60hits);
console.log('Global five-part, two-type mean earliest-finish gain at 60 slots',
  mean(batches.filter(x=>x.order==='global'&&x.recipe==='AAABB'),x=>x.gainE));
const a=batches.filter(x=>x.m>=5);
console.log('At 60 slots, ties with earliest and ties certified by inventory',
  count(a,x=>!x.gainE),count(a,x=>x.early===x.bound));
console.log('Positive deficits at 60 against the H-maximizing packing',
  count(a,x=>x.optimal>x.fixed),'versus switching among four',count(a,x=>x.gain>0));
console.log('Five-part two-type thresholds (order, earliest, joint)',
  cells.filter(x=>x.recipe==='AAABB').map(x=>[x.order,x.QE95,x.Q95]));
const example=decisions.find(x=>x.seed===51002138 && x.order==='local');
assert.deepEqual([example.rhoC,example.rhoF,example.lower,example.upper],[1,2,1,1]);
console.log('Selected five-part example',example);
save('decisions.tex',tex);

// Independent small-instance check. Enumerate every maximum packing of
// AAABB in each binary word of length 17 by branching on complete starts.
// For a given packing try every possible partial suffix length directly.
// Finish the entire independent enumeration and identify all minimizers
// before checking the path algorithm's output for this word.
function verifyFive() {
  const m=5,n=17,words=2**n;
  const T=Buffer.alloc(n),P=Buffer.from('AAABB');
  const totals={recipe:'AAABB',n,words,packings:0,positive:0,lowerTight:0,
    lowerViolated:0,largestMinimum:0,nonconcave:0};
  const ones=new Int32Array(n+1),lo=new Int32Array(n+1);
  const dp=new Int32Array((n+1)**2);
  for(let word=0;word<words;word++) {
    for(let t=1;t<=n;t++) ones[t]=ones[t-1]+((word>>(t-1))&1);
    const starts=[];
    for(let i=0;i+m<=n;i++) if(ones[i+m]-ones[i]===2) starts.push(i);
    let K=-1;
    const masks=[];
    function extend(next,k,mask) {
      if(k>K) {K=k;masks.length=0;}
      if(k===K) masks.push(mask);
      for(const i of starts) if(i>=next) extend(i+m,k+1,mask|(31<<i));
    }
    extend(0,0,0);
    const u=n-m*K, J=new Int32Array(u+1),profiles=[];
    totals.packings+=masks.length;
    for(const mask of masks) {
      for(let t=1;t<=n;t++) {
        lo[t]=t;
        for(let d=1;d<=Math.min(m-1,t);d++) {
          const b=ones[t]-ones[t-d];
          if((mask&(1<<(t-d))) || b>2 || d-b>3) break;
          lo[t]=t-d;
        }
      }
      const f=new Int32Array(u+1);
      for(let q=1;q<=u;q++) {
        const s=q*(n+1);
        for(let t=1;t<=n;t++) {
          let best=dp[s+t-1];
          for(let i=lo[t];i<t;i++) best=Math.max(best,dp[s-n-1+i]+t-i);
          dp[s+t]=best;
        }
        f[q]=dp[s+n];
        J[q]=Math.max(J[q],f[q]);
      }
      profiles.push(f);
    }
    const M=prices(J,m), H=sum(M.slice(1,-1));
    let optimum=Infinity,bestH=-Infinity,worstTie=0;
    const losses=[];
    for(const f of profiles) {
      const v=checkRegret(J,f,M,m);
      losses.push(v.rho);
      optimum=Math.min(optimum,v.rho);
      if(v.H>bestH) {bestH=v.H;worstTie=v.rho;}
      else if(v.H===bestH) worstTie=Math.max(worstTie,v.rho);
    }
    // A one bit represents B. The interval mask uses bit i for position i.
    for(let i=0;i<n;i++) T[i]=((word>>i)&1)?66:65;
    const result=minimaxPacking(prepare(T,P),K);
    assert.equal(result.rho,optimum);
    assert.equal(result.starts.length,K);
    const mask=result.starts.reduce((a,i)=>a|(31<<i),0);
    const index=masks.indexOf(mask);
    assert.ok(index>=0);
    assert.equal(losses[index],optimum);
    const lb=Math.ceil((H-bestH)/(m-2));
    assert.equal(J[u],u);
    if(lb>optimum) totals.lowerViolated++;
    assert.ok(lb<=optimum && optimum<=worstTie && worstTie<=H-bestH);
    totals.positive+=+(optimum>0);
    totals.lowerTight+=+(optimum>0 && lb===optimum);
    totals.largestMinimum=Math.max(totals.largestMinimum,optimum);
    totals.nonconcave+=+J.some((y,q)=>q>=2 && y+J[q-2]>2*J[q-1]);
  }
  const ref=readCSV('census.csv').find(x=>x.recipe==='AAABB');
  assert.deepEqual([totals.words,totals.positive,totals.nonconcave],
    [ref.words,ref.noPacking,ref.nonconcave]);
  console.log('Enumeration of maximum packings',totals);
  csv('regret-check.csv',[totals]);
}
verifyFive();
