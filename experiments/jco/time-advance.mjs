// Raw timings. Each process receives only input identifiers and its method.
// The parent runs one worker at a time. No label recount or validation
// runs inside a timed search. Keep paired observations in the same order.
import assert from 'node:assert/strict';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {writeFileSync} from 'node:fs';
import {generator,shuffle} from '../inputs.mjs';
import {methods,input,measure,sizes} from './policies.mjs';
import {design,extra,save,stress} from './study-io.mjs';
const clock=process.hrtime.bigint;
const shuffleSeed=635273;
function make(x) {return {...x,...input(x.m,x.k,x.n,x.seed,x.order)};}
if(process.argv[2]==='--worker') {
  const [method,mm,bb,nn]=process.argv.slice(3);
  const m=+mm,block=+bb,n=+nn;
  const warm=design(m,block,true).map(make);
  const study=n===504?shuffle(design(m,block),generator(shuffleSeed+100*m+block)):[extra(n,block)];
  const records=study.map(make);
  const warmStart=clock();
  for(const {T,P} of warm) measure(method,T,P);
  const warmNs=Number(clock()-warmStart),warmKiB=process.resourceUsage().maxRSS;
  const results=[];
  for(const {T,P,...x} of records) {
    const {answer:a,row}=measure(method,T,P);
    assert.equal(a.starts.length,row.K);
    results.push({...x,method,block,...row,value:method==='early'?row.K:
      method==='cover'?a.score:method==='H'?(a.H??''):method==='bounds'?a.delta:a.rho});
  }
  const rssKiB=process.resourceUsage().maxRSS;
  process.stdout.write(JSON.stringify({warmNs,warmKiB,rssKiB,results}));
} else {
  const dir=process.argv[2]??'run-jco',rng=generator(shuffleSeed);
  const machine={processor:os.cpus()[0].model.trim(),logicalCPUs:os.cpus().length,
    memoryBytes:os.totalmem(),os:os.version(),release:os.release(),architecture:os.arch(),
    node:process.version,v8:process.versions.v8,clock:'process.hrtime.bigint',
    peak:'process.resourceUsage().maxRSS (KiB)',shuffleSeed,warmCalls:60,
    callsPerStudyWorker:60,callsPerStressWorker:1,blocks:20,stressRounds:11};
  const runs=[],workers=[];
  function worker(method,m,b,n) {
    const start=clock();
    const proc=spawnSync(process.execPath,[process.argv[1],'--worker',method,m,b,n],
      {encoding:'utf8',windowsHide:true});
    const wallNs=Number(clock()-start);
    if(proc.status!==0) throw new Error(String(proc.stderr||proc.error));
    const {warmNs,warmKiB,rssKiB,results}=JSON.parse(proc.stdout);
    assert.equal(results.length,n===504?60:1);
    const worker=workers.length;
    workers.push({worker,m,n,block:b,method,wallNs,warmNs,warmKiB,rssKiB});
    results.forEach((r,i)=>runs.push({worker,i,m:r.m,k:r.k,n:r.n,seed:r.seed,order:r.order,
      block:r.block,method:r.method,K:r.K,value:r.value,prep:r.prep,graph:r.graph,
      deficits:r.deficits,search:r.search,ns:r.ns}));
  }
  for(let b=0;b<machine.blocks;b++) {
    for(const m of shuffle(sizes.slice(),rng)) for(const method of shuffle(methods.slice(),rng))
      worker(method,m,b,504);
    if(b<machine.stressRounds) for(const n of shuffle(stress.slice(),rng))
      worker('exact',extra(n,b).m,b,n);
    console.log('Completed round',b+1,workers.length,'processes,',runs.length,'measurements');
  }
  assert.equal(runs.length,6000*methods.length+stress.length*machine.stressRounds);
  save(dir,'advance-times',runs);
  save(dir,'advance-workers',workers);
  writeFileSync(join(dir,'advance-machine.json'),JSON.stringify(machine,null,2)+'\n');
}
