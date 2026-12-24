// Large-recipe follow-up. A fresh process measures just one call. No method
// receives a packing, a profile, or the results of a different method.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {generator,shuffle} from '../inputs.mjs';
import {input,measure} from './policies.mjs';
import {design,save} from './study-io.mjs';

export const limit=1000000,rounds=11,shuffleSeed=736585,heapMiB=6144;
export function schedule() {
  const rng=generator(shuffleSeed),runs=[];
  for(let rep=0;rep<rounds;rep++) {
    const cells=[];
    for(const m of [12,16]) for(const k of [2,4])
      for(const n of [960,1920,7680,15360]) cells.push({m,k,n});
    for(const {m,k,n} of shuffle(cells,rng))
      for(const method of shuffle(['one','shared','exact'],rng))
        runs.push({rep,m,k,n,seed:81000000+100000*m+n+rep,method});
  }
  return runs;
}
function make({m,k,n,seed,order='long'}) {return input(m,k,n,seed,order);}
function worker(run) {
  const {rep,m,method}=run;
  const {T,P}=make(run),warm=design(m,rep,true).map(make);
  const start=process.hrtime.bigint();
  for(const x of warm) measure(method,x.T,x.P);
  const warmNs=Number(process.hrtime.bigint()-start),warmKiB=process.resourceUsage().maxRSS;
  const budget={limit,passes:[]};
  const {answer:a,row}=measure(method,T,P,false,budget);
  const rssKiB=process.resourceUsage().maxRSS;
  const status=a?.limited?'limit':a?'solved':'infeasible';
  if(status==='solved') assert.equal(row.K,a.starts.length);
  if(status==='infeasible') assert.equal(method,'one');
  assert.equal(status==='limit',budget.passes.some(x=>x.keys>limit));
  return {status,K:row.K,rho:a?.rho??'',ns:row.ns,prep:row.prep,graph:row.graph??'',
    deficits:row.deficits??'',search:row.search??'',warmNs,warmKiB,rssKiB,
    passes:budget.passes.map(p=>p.r+'='+p.keys).join(' '),starts:a?.starts?.join(' ')??''};
}
function bench(dir) {
  const machine={processor:os.cpus()[0].model.trim(),logicalCPUs:os.cpus().length,
    memoryBytes:os.totalmem(),os:os.version(),release:os.release(),architecture:os.arch(),
    node:process.version,v8:process.versions.v8,clock:'process.hrtime.bigint',
    peak:'process.resourceUsage().maxRSS (KiB)',warmCalls:60,callsPerWorker:1,
    shuffleSeed,rounds,heapMiB,limit};
  const records=[];
  for(const [id,r] of schedule().entries()) {
    const t=process.hrtime.bigint();
    const proc=spawnSync(process.execPath,['--max-old-space-size='+heapMiB,process.argv[1],
      '--worker',id],{encoding:'utf8',windowsHide:true});
    const wallNs=Number(process.hrtime.bigint()-t);
    if(proc.status!==0) throw Error('Worker '+id+' '+String(proc.stderr||proc.error));
    records.push({id,...r,...JSON.parse(proc.stdout),wallNs});
    if(records.length%48===0) {
      console.log('Round',r.rep+1,'workers',records.length,'stopped',records.filter(x=>x.status==='limit').length);
    }
  }
  assert.equal(records.length,528);
  save(dir,'scale-times',records);
  writeFileSync(join(dir,'scale-machine.json'),JSON.stringify(machine,null,2)+'\n');
}
if(import.meta.main) {
  if(process.argv[2]==='--worker') process.stdout.write(JSON.stringify(worker(schedule()[+process.argv[3]])));
  else bench(process.argv[2]??'run-jco');
}
