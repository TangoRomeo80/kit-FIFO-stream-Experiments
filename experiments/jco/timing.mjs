// One invocation per measured method and batch. Only the parent writes results.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import os from 'node:os';
import {generator,mixed,shuffle} from '../inputs.mjs';
import {solve} from '../solvers.mjs';
import {checkPlan} from '../validate.mjs';
import {prepare,smallCover,fullCover,recover} from '../validate-structure.mjs';
import {pairPlan} from './pairs.mjs';
import {recipe,sizes} from './profiles.mjs';

const methods={
  single:(T,P,q)=>solve(T,P,q),
  scalar:(T,P,q)=>solve(T,P,q),
  pair:(T,P,q)=>pairPlan(prepare(T,P),q),
  split:(T,P,q)=>recover(prepare(T,P),q),
  cover:(T,P,q)=>smallCover(prepare(T,P))(q),
  threshold:(T,P)=>fullCover(prepare(T,P))
};

if (process.argv[2]==='--worker') {
  const [m,n,q,seed]=process.argv.slice(3,7).map(Number);
  const method=process.argv[7], fn=methods[method], P=recipe(m,4);
  const warmN=960, warmQ=Math.min(120,q);
  for(let r=0;r<4;r++) fn(mixed(P,warmN/m,seed+100+r),P,warmQ);
  const T=mixed(P,n/m,seed);
  const start=process.hrtime.bigint();
  const answer=fn(T,P,q);
  const ns=Number(process.hrtime.bigint()-start);
  const rss=process.resourceUsage().maxRSS;
  const {K,L,partial}=answer;
  checkPlan(T,P,method==='threshold'?n:q,answer);
  console.log(JSON.stringify({ns,rss,K,L,occupied:partial.length}));
} else {
  const out=process.argv[2]??'run-jco';
  mkdirSync(out,{recursive:true});
  const target=join(out,'timing.csv');
  const machine={processor:os.cpus()[0].model,logicalCPUs:os.cpus().length,
    memoryBytes:os.totalmem(),os:os.version(),release:os.release(),architecture:os.arch(),
    node:process.version,v8:process.versions.v8,clock:'process.hrtime.bigint',peak:'maxRSS (KiB)',
    warmups:4,replicates:11,shuffleSeed:9700521};
  writeFileSync(join(out,'machine.json'),JSON.stringify(machine,null,2)+'\n');
  writeFileSync(target,'m,n,q,rep,seed,method,ns,rssKiB,K,L,occupied,early,order\n');
  const rng=generator(machine.shuffleSeed), settings=sizes.map(m=>[m,7680,960]);
  settings.push([8,1920,240],[8,15360,1920],[8,1920,16],[8,7680,16],[8,15360,16],[8,7680,1]);
  let order=0;
  for(let rep=0;rep<11;rep++) {
    for(const [m,n,q] of shuffle(settings.slice(),rng)) {
      const seed=81000000+m*100000+n+rep;
      const set=q===1?['single','pair','split']:['scalar','pair','split'];
      if(m===4) set.push('cover');
      if(q===n/8) set.push('threshold');
      const batch={};
      for(const method of shuffle(set,rng)) {
        const run=spawnSync(process.execPath,[process.argv[1],'--worker',m,n,q,seed,method],{encoding:'utf8',windowsHide:true});
        if(run.status!==0) throw new Error(String(run.stderr||run.error));
        batch[method]={...JSON.parse(run.stdout),order:order++};
      }
      const P=recipe(m,4),T=mixed(P,n/m,seed);
      const E=solve(T,P,q,{greedy:true,plan:false});
      const ref=batch.scalar??batch.single;
      assert.ok(E.L<=ref.L && E.u>q);
      for(const [method,r] of Object.entries(batch)) {
        assert.equal(r.K,E.K);
        if(method==='threshold') {
          assert.equal(r.L,E.u);
          // Independent explicit-length cover DP on the balanced all-usable input.
          const {left}=prepare(T,P), a=new Float64Array(n+1);
          for(let i=1;i<=n;i++) {
            a[i]=-Infinity;
            for(let j=left[i];j<i;j++)
              a[i]=Math.max(a[i],a[j]+(i-j===m?n+1:-1));
          }
          assert.equal(r.K*(n+1)-r.occupied,a[n]);
        } else assert.equal(r.L,ref.L);
        assert.ok(r.rss>0 && r.ns>0);
        appendFileSync(target,[m,n,q,rep,seed,method,r.ns,r.rss,r.K,r.L,r.occupied,E.L,r.order].join(',')+'\n');
      }
    }
    console.log('Matched round',rep+1,'completed, isolated runs',order);
  }
  assert.equal(order,11*(12*3+1+8));
}
