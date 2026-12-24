// Validate the complete-interval choices of Algorithms 7 and 8.
// Recompute actual capacity profiles without using prices or the graph.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {streams} from './profiles.mjs';
import {prepare} from '../validate-structure.mjs';
import {solve} from '../solvers.mjs';
import {bestPacking,minimaxPacking} from './advance.mjs';

const dir=process.argv[2]??'run-jco';
const path=name=>join(dir,name);
function rows(name) {
  const [head,...values]=readFileSync(path(name),'utf8').trim().split(/\r?\n/);
  const keys=head.split(',');
  return values.map(s=>Object.fromEntries(s.split(',').map((v,i)=>[keys[i],v])));
}

// X has zero budget throughout this experiment.
function freeProfile(T,P,K,starts) {
  const m=P.length;
  assert.equal(starts.length,K);
  assert.ok(!P.includes(88));
  const rest=Uint8Array.from(T),sorted=Uint8Array.from(P).sort();
  let end=0;
  for(const i of starts) {
    assert.ok(i>=end && i+m<=T.length);
    end=i+m;
    assert.deepEqual(rest.slice(i,end).sort(),sorted);
    rest.fill(88,i,end);
  }
  const res=solve(rest,P,T.length,{profile:true,plan:false});
  assert.equal(res.K,0);
  return res.profile;
}

// A supplied tolerance must bypass doubling. Recount the sparse leaves
// independently of the insertion counter and compare to the dense bound.
function testOnce(p,K,r) {
  const audit=[],budget={limit:Number.MAX_SAFE_INTEGER,passes:[]};
  const a=minimaxPacking(p,K,r,{audit,budget});
  if(!K || p.m<=4) {
    assert.equal(a.rho,0);
    assert.deepEqual(audit,[]);
    assert.deepEqual(budget.passes,[]);
  } else {
    assert.equal(audit.length,1);
    const {total,largest}=audit[0];
    assert.deepEqual(budget.passes,[{r,keys:total}]);
    assert.equal(audit[0].r,r);
    assert.ok(largest>=1 && largest<=(r+1)**(p.m-3));
    if(a!==null) assert.ok(a.rho<=r);
  }
  return a;
}

function verify(T,P,known,dec,curve) {
  const p=prepare(T,P),K=+known.K;
  const H=bestPacking(p,K);
  assert.equal(H.H,+known.fixedH);
  assert.equal(+H.multiple,+known.multiple);
  const f=freeProfile(T,P,K,H.starts);
  assert.equal(f.at(-1),curve.u);
  const opt=minimaxPacking(p,K);
  const v=freeProfile(T,P,K,opt.starts);
  assert.equal(v.at(-1),curve.u);
  let actual=0;
  for(let q=0;q<=p.n;q++) {
    const j=curve.J[q]??curve.u;
    assert.equal(f[q],curve.F[q]??curve.u);
    assert.ok(v[q]<=j);
    actual=Math.max(actual,j-v[q]);
  }
  assert.equal(actual,opt.rho);
  assert.equal(+(actual>0),+known.noPacking);
  assert.ok(+dec.lower<=actual && actual<=+dec.upper);
  // The single test at one uses the same batches as full minimization.
  // Its packing may differ from the saved optimum when the minimum ties.
  const one=testOnce(p,K,1);
  if(actual>1) assert.equal(one,null);
  else {
    assert.equal(one.rho,actual);
    const g=freeProfile(T,P,K,one.starts);
    assert.equal(g.reduce((worst,x,q)=>Math.max(worst,(curve.J[q]??curve.u)-x),0),actual);
  }
  if(actual) {
    if(actual-1!==1) assert.equal(testOnce(p,K,actual-1),null);
    if(actual!==1) assert.equal(testOnce(p,K,actual).rho,actual);
  }
  return opt;
}

function controls() {
  for(const [t,r] of [['','A'],['XXXX','A'],['AAAX','A'],['ABXBA','AB'],
      ['ABCAB','ABC'],['AAABCA','AABC'],['AAA','AAABB'],['XXAAABBXX','AAABB']]) {
    const T=Buffer.from(t),P=Buffer.from(r),p=prepare(T,P);
    const {K,profile}=solve(T,P,T.length,{profile:true,plan:false});
    const a=testOnce(p,K,0);
    assert.equal(a.rho,0);
    assert.deepEqual(freeProfile(T,P,K,a.starts),profile);
  }
  const P=Buffer.from('AAABB');
  for(let b=1;b<=10;b++) {
    const T=Buffer.from(Array(b).fill('AABAABBABBAABBABA').join('X'));
    const p=prepare(T,P);
    const {K,profile}=solve(T,P,T.length,{profile:true,plan:false});
    const opt=minimaxPacking(p,K),H=bestPacking(p,K);
    const loss=starts=>{
      const f=freeProfile(T,P,K,starts);
      return profile.reduce((best,j,q)=>Math.max(best,j-f[q]),0);
    };
    assert.equal(K,2*b);
    assert.equal(loss(H.starts),b);
    assert.equal(loss(opt.starts),Math.ceil(b/2));
    assert.equal(opt.rho,Math.ceil(b/2));
    assert.equal(testOnce(p,K,opt.rho-1),null);
    const loose=testOnce(p,K,opt.rho+1);
    assert.equal(loose.rho,opt.rho);
    assert.equal(loss(loose.starts),opt.rho);
    // Deliberately stop a feasible test after the source key. This
    // outcome is distinct from a completed negative decision.
    const budget={limit:1,passes:[]};
    assert.deepEqual(minimaxPacking(p,K,opt.rho,{budget}),{limited:true});
    assert.deepEqual(budget.passes,[{r:opt.rho,keys:2}]);
  }
}

controls();
const batches=rows('batches.csv'),bounds=rows('commitments.csv');
const curves=gunzipSync(readFileSync(path('profiles.jsonl.gz'))).toString('utf8').trim().split('\n');
assert.equal(curves.length,7200);
assert.equal(bounds.length,curves.length);
assert.equal(batches.length,curves.length);
const out=['m,k,seed,order,lower,upper,exact,zeroBasedCompleteStarts'];
let last,orders,open=0,additional=0,impossible=0;
const hist={},bySize=new Map();
for(let i=0;i<batches.length;i++) {
  const row=batches[i],dec=bounds[i],curve=JSON.parse(curves[i]);
  const {m,k,seed,order}=row,P=Buffer.from(row.recipe);
  assert.deepEqual([seed,order],[dec.seed,dec.order]);
  assert.deepEqual([+seed,order],[curve.seed,curve.order]);
  if(last!==seed) {last=seed;orders=streams(P,+seed);}
  const {rho,starts}=verify(orders[order],P,row,dec,curve);
  if(+m>=5) {
    hist[rho]=(hist[rho]??0)+1;
    if(!bySize.has(m)) bySize.set(m,[0,0,0,0,0,0,0]);
    const cells=bySize.get(m);
    assert.ok(Number.isInteger(rho) && rho>=0 && rho<=3,'Update the table if the observed range changes');
    cells[rho]++;
    cells[4]+=+(+dec.rhoE<=1);
    cells[5]+=+(+dec.upper<=1);
    cells[6]+=+(rho<=1);
    open+=(+dec.lower<+dec.upper);
    additional+=(+dec.upper>1 && rho<=1);
    impossible+=(+dec.lower<=1 && rho>1);
  } else assert.equal(rho,0);
  out.push([m,k,seed,order,dec.lower,dec.upper,rho,starts.join(' ')].join(','));
}
console.log('Verified exact and one-part results',batches.length,'batches');
console.log('m>=5, original four plans (R, before reallocation)',{hist,open,additional,impossible});
const totals=Array(7).fill(0);
const table=['% Generated by experiments/jco/verify-advance.mjs.',
  '\\newcommand{\\MinimaxRows}{%'];
for(const [m,cells] of bySize) {
  assert.equal(cells.slice(0,4).reduce((a,b)=>a+b),1200);
  assert.equal(cells[0]+cells[1],cells[6]);
  assert.ok(cells[4]<=cells[5] && cells[5]<=cells[6]);
  cells.forEach((x,j)=>totals[j]+=x);
  table.push([m,...cells].join(' & ')+' \\\\');
}
assert.equal(totals[6]-totals[5],additional);
table.push(['\\midrule All',...totals].join(' & ')+' \\\\','}');
if(process.argv.includes('--write')) {
  writeFileSync(path('minimax.csv'),out.join('\n')+'\n');
  writeFileSync(path('minimax.tex'),table.join('\n')+'\n');
}
