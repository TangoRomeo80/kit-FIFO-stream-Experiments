// Regenerate the tables, figure data and numeric summaries from the raw runs.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {join} from 'node:path';
import {sizes,recipe} from './profiles.mjs';

const dir=process.argv[2]??'run-jco';
const file=name=>join(dir,name);
function read(name) {
  const [head,...rest]=readFileSync(file(name+'.csv'),'utf8').trim().split(/\r?\n/);
  const keys=head.split(',');
  return rest.map(s=>{
    const cols=s.split(',');
    assert.equal(keys.length,cols.length);
    return Object.fromEntries(cols.map((v,j)=>[keys[j],isNaN(+v)?v:+v]));
  });
}
const out=(name,lines)=>writeFileSync(file(name),lines.join('\n')+'\n');
function csv(name,rows) {
  const keys=Object.keys(rows[0]);
  out(name+'.csv',[keys.join(','),...rows.map(r=>keys.map(k=>r[k]).join(','))]);
}
const latex=['% Generated from the saved runs by experiments/jco/report.mjs.'];
function macro(name,rows) {
  latex.push('\\newcommand{\\'+name+'}{%',...rows.map(r=>r.join(' & ')+' \\\\'),'}');
}
const sum=(a,f)=>a.reduce((s,x)=>s+Number(f(x)),0);
const avg=(a,f)=>sum(a,f)/a.length;
function variance(a,f) {
  const u=avg(a,f);
  return sum(a,x=>(f(x)-u)**2)/(a.length-1);
}
const round=(v,d=3)=>(Math.round(v*10**d+1e-8)/10**d).toFixed(d);
const pct=(a,f)=>round(100*avg(a,f),1);
const number=x=>x.toString().replace(/\B(?=(\d{3})+(?!\d))/g,'{,}');
const sets=(a,key)=>Object.values(Object.groupBy(a,key));
function se(a,f) {
  // Fixed recipe strata, one observation per seed in each stratum.
  return Math.sqrt(sum(sets(a,x=>x.recipe),s=>s.length*variance(s,f)))/a.length;
}
const census=read('census'), sharp=read('sharp'), witnesses=read('witnesses');
assert.equal(census.length,11);
assert.equal(new Set(census.map(x=>x.recipe)).size,11);
for(const r of census) {
  assert.ok(r.n===17 && r.words===2**17 && r.words>=r.noCover &&
    r.noCover>=r.noPacking && r.noPacking>=r.nonconcave && r.multiple>=r.noPacking);
  if(r.m===4) assert.equal(r.noCover,0);
}
assert.equal(sharp.length,18);
for(const r of sharp) assert.deepEqual([r.K,r.earliest,r.joint],[r.q*(r.m-2),r.q,r.q*(r.m-1)]);
assert.ok(witnesses.some(r=>r.event==='nonconcave' && r.word==='AABAABBABBAABBABA'));
macro('CensusRows',census.map(r=>[r.m,r.recipe.split('B').length-1,
  ...[r.multiple,r.noCover,r.noPacking,r.nonconcave].map(x=>'\\('+number(x)+'\\)')]));

const B=read('batches'), orders=['local','global','skew'];
const curves=gunzipSync(readFileSync(file('profiles.jsonl.gz'))).toString().trim().split('\n').map(v=>JSON.parse(v));
assert.equal(B.length,7200);
assert.equal(B.length,curves.length);
const at=(x,k,q)=>x.p[k][q]??x.u;
const best=(x,q)=>Math.max(at(x,'E',q),at(x,'R',q),at(x,'F',q),at(x,'C',q));
let idx=0;
for(const m of sizes) for(const k of [2,4]) for(let rep=0;rep<200;rep++) for(const order of orders) {
  const x=B[idx],p=curves[idx++];
  const seed=51000000+1000*(sizes.indexOf(m)*2+(k===4))+rep;
  assert.deepEqual([x.m,x.k,x.recipe,x.seed,x.rep,x.order,x.q,x.n,p.seed,p.order,p.u],
    [m,k,recipe(m,k).toString(),seed,rep,order,60,504,seed,order,480-x.K*m]);
  x.p=p;
  const h={};
  let jump=0,tighter=0,pe=0,pb=0;
  for(const [key,col] of Object.entries({J:'optimal',E:'early',R:'late',F:'fixed',C:'cover',U:'bound'})) {
    const v=p[key];
    assert.equal(v.length,p.J.length);
    assert.equal(v[0],0);
    assert.equal(v.at(-1),x.u);
    assert.equal(at(x,key,60),x[col]);
    if(key==='U') continue;
    const profit=new Array(m-1).fill(0);
    for(let q=1;q<v.length;q++) {
      const d=v[q]-v[q-1];
      assert.ok(d>=0 && d<m && (d>0||v[q]===x.u) && v[q]<=p.J[q]);
      if(q>=2) {
        const delta=d-v[q-1]+v[q-2];
        if(key==='J') jump=Math.max(delta,jump);
        else assert.ok(delta<=0);
      }
      if(['F','C','J'].includes(key)) for(let z=1;z<=m-2;z++)
        profit[z]=Math.max(profit[z],v[q]-z*q);
    }
    h[key]=sum(profit,t=>t);
  }
  for(let q=0;q<p.J.length;q++) {
    const j=p.J[q],u=p.U[q],simple=Math.min(x.u,(m-1)*q);
    assert.ok(j<=u && u<=simple && p.E[q]*(m-1)>=j);
    if(u<simple) ++tighter;
    pe=Math.max(pe,j-p.E[q]);
    pb=Math.max(pb,j-best(x,q));
  }
  assert.deepEqual([x.Q,x.QE,x.QR,x.largestJump,x.nonconcave,x.noCover,x.noPacking,x.H,x.coverH,x.fixedH],
    [p.J.indexOf(x.u),p.E.indexOf(x.u),p.R.indexOf(x.u),jump,+(jump>0),
    +p.J.some((v,i)=>v!==p.C[i]),+p.J.some((v,i)=>v!==p.F[i]),h.J,h.C,h.F]);
  assert.deepEqual([x.best,x.gainE,x.gain,x.peak,x.peakE,x.tightened],
    [best(x,60),x.optimal-x.early,x.optimal-x.best,pb,pe,tighter]);
  assert.ok(x.noCover>=x.noPacking && x.noPacking>=x.nonconcave && x.multiple>=x.noPacking);
  assert.equal(x.noCover,+(h.C<h.J));
  assert.equal(x.noPacking,+(h.F<h.J));
  assert.equal(tighter>0,order==='skew');
  if(m===4) assert.equal(x.noCover,0);
}

const long=B.filter(x=>x.m>4);
const globalRows=[], summaries=[];
function summarize(a,tag) {
  const r={group:tag,N:a.length};
  for(const [key,f] of Object.entries({
    zero:x=>x.K===0,multiple:x=>x.multiple,noCover:x=>x.noCover,noPacking:x=>x.noPacking,
    nonconcave:x=>x.nonconcave,earlyWin:x=>x.gainE>0,bestWin:x=>x.gain>0,anyWin:x=>x.peak>0,
    thresholdWin:x=>x.QE>x.Q,tightAnywhere:x=>x.tightened>0,tight60:x=>x.simple>x.bound
  })) r[key]=sum(a,f);
  for(const [key,f] of Object.entries({
    K:x=>x.K,Q:x=>x.Q,QE:x=>x.QE,Qsaved:x=>x.QE-x.Q,J:x=>x.optimal,
    gainE:x=>x.gainE,gainR:x=>x.optimal-x.late,gainF:x=>x.optimal-x.fixed,
    gainC:x=>x.optimal-x.cover,gainBest:x=>x.gain,peak:x=>x.peak,peakE:x=>x.peakE,
    tighten:x=>x.simple-x.bound,remaining:x=>x.bound-x.optimal
  })) {r[key]=round(avg(a,f),5);r[key+'SE']=round(se(a,f),5);}
  r.maxGap=Math.max(...a.map(x=>x.peak));
  summaries.push(r);
  return r;
}
for (const m of sizes) for(const k of [2,4]) for(const order of orders) {
  const a=B.filter(x=>x.m===m && x.k===k && x.order===order);
  const r=summarize(a,[m,k,order].join('-'));
  if(order==='global') globalRows.push([m,k,round(+r.K,2),pct(a,x=>x.noCover),pct(a,x=>x.noPacking),
    round(+r.Q,1),round(+r.gainE),round(+r.gainBest),pct(a,x=>x.peak>0)]);
}
macro('GlobalRows',globalRows);
const orderRows=[];
for(const order of orders) {
  const a=long.filter(x=>x.order===order),r=summarize(a,'m5plus-'+order);
  const pm=key=>'\\('+round(+r[key])+'\\pm'+round(+r[key+'SE'])+'\\)';
  orderRows.push([order==='skew'?'Skewed':order[0].toUpperCase()+order.slice(1),r.zero,
    r.noCover,r.noPacking,r.earlyWin,r.bestWin,pm('gainE'),pm('gainBest')]);
  console.log(order,orderRows.at(-1).join(' '),'Q savings',r.Qsaved,'peak',r.peak,'remaining',r.remaining);
}
macro('OrderRows',orderRows);
csv('summary',summaries);
for (const x of long.filter(x=>x.nonconcave)) {
  for(let i=2;i<x.p.J.length;i++) if(x.p.J[i]-2*x.p.J[i-1]+x.p.J[i-2]>0)
    console.log('Rising increment',x.seed,x.order,i,x.p.J.slice(i-2,i+1));
}
console.log('m>=5 counts',long.length,'no cover / no packing / rising increment / early win / best win / any win',
  ...['noCover','noPacking','nonconcave','gainE','gain','peak'].map(key=>sum(long,x=>x[key]>0)));
console.log('Peak = 1',sum(long,x=>x.peak===1),'no common packing but peak = 0',
  sum(long,x=>x.noPacking && !x.peak));
assert.ok(long.every(x=>x.noPacking || !x.peak));
const globals=long.filter(x=>x.order==='global');
console.log('Global mean gaps (earliest, latest, cover, fixed, best)',
  ...['early','late','cover','fixed','best'].map(k=>round(avg(globals,x=>x.optimal-x[k]))));

// The figure averages over seeds at each q. A separate mean of per-batch
// maxima appears in summary.csv. The two summaries need not agree.
const graph=[5,8,12,16].map(m=>long.filter(x=>x.m===m&&x.k===2&&x.order==='global'));
const lines=['q '+graph.flatMap(a=>['E'+a[0].m,'B'+a[0].m]).join(' ')];
for(let q=0;q<=504;q++) {
  const points=graph.flatMap(a=>[avg(a,x=>at(x,'J',q)-at(x,'E',q)),avg(a,x=>at(x,'J',q)-best(x,q))]);
  if(q<=105) lines.push([q,...points.map(y=>round(y))].join(' '));
  else assert.ok(points.every(y=>!y));
}
out('curves.dat',lines);
for(const a of graph) {
  const describe=f=>{
    const series=Array.from({length:106},(_,q)=>avg(a,x=>at(x,'J',q)-f(x,q)));
    const high=Math.max(...series);
    return {high,q:series.flatMap((value,q)=>value===high?[q]:[])};
  };
  const earliest=describe((x,q)=>at(x,'E',q)), four=describe(best);
  if(a[0].m===12) {
    assert.deepEqual(earliest,{high:6.445,q:[29]});
    assert.deepEqual(four,{high:0.560,q:[38,39]});
  }
  console.log('Two types, m =',a[0].m,'peaks over earliest and best',earliest,four);
}

// Time and peak resident memory are summarized within method and setting.
const times=read('timing'),timings=[],rows=[];
assert.equal(times.length,495);
assert.deepEqual(times.map(x=>x.order).sort((a,b)=>a-b),Array.from({length:495},(_,i)=>i));
const settings=sizes.map(m=>[m,7680,960]);
settings.push([8,1920,240],[8,15360,1920],[8,1920,16],[8,7680,16],[8,15360,16],[8,7680,1]);
function quantile(a,f,p) {
  const v=a.map(f).sort((a,b)=>a-b), i=p*(v.length-1), j=Math.floor(i);
  return v[j]+(i-j)*(v[Math.ceil(i)]-v[j]);
}
for(const [m,n,q] of settings) {
  const group=times.filter(x=>x.m===m && x.n===n && x.q===q);
  const primary=q===1?'single':'scalar';
  const methods=[primary,'pair','split'];
  if(m===4) methods.push('cover');
  if(q===n/8) methods.push('threshold');
  for(let rep=0;rep<11;rep++) {
    const cell=group.filter(x=>x.rep===rep),a=cell.find(x=>x.method===primary);
    assert.deepEqual(cell.map(x=>x.method).sort(),methods.slice().sort());
    for(const x of cell) {
      assert.equal(x.seed,81000000+m*100000+n+rep);
      assert.ok(x.ns>0 && x.rssKiB>0 && x.K===a.K && x.early===a.early);
      if(x.method==='threshold') assert.equal(x.L,n-m*x.K);
      else assert.ok(x.L===a.L && x.L>=x.early && x.occupied<=q);
    }
  }
  const measures={};
  for(const method of methods) {
    const a=group.filter(x=>x.method===method);
    const r={m,n,q,method,N:a.length};
    for(const [key,f] of [['ms',x=>x.ns/1e6],['MiB',x=>x.rssKiB/1024]]) {
      for(const p of [0.25,0.50,0.75]) r[key+p*100]=round(quantile(a,f,p),5);
    }
    r.meanGain=method==='threshold'?'':round(avg(a,x=>x.L-x.early),5);
    r.wins=method==='threshold'?'':sum(a,x=>x.L>x.early);
    r.meanOccupied=round(avg(a,x=>x.occupied),4);
    measures[method]=r;
    timings.push(r);
  }
  const t=method=>round(+measures[method].ms50,2);
  const rss=method=>round(+measures[method].MiB50,1);
  rows.push([m,'\\('+number(n)+'\\)','\\('+number(q)+'\\)',t(primary),t('pair'),t('split'),
    rss(primary),rss('split'),round(+measures[primary].meanGain,2)]);
}
csv('benchmark',timings);
macro('PlanRows',rows);
out('results.tex',latex);
console.log('Verified',times.length,'measurements and',B.length,'matched batch profiles.');
