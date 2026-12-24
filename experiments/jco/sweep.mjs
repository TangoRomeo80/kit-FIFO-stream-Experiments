import assert from 'node:assert/strict';
import {writeFileSync,createWriteStream,mkdirSync} from 'node:fs';
import {createGzip} from 'node:zlib';
import {once} from 'node:events';
import {pipeline} from 'node:stream/promises';
import {join} from 'node:path';
import {solve} from '../solvers.mjs';
import {checkPlan} from '../validate.mjs';
import {classify,concave,recipe,sizes,streams} from './profiles.mjs';

const out=process.argv[2]??'run-jco';
mkdirSync(out,{recursive:true});
const zip=createGzip({level:6});
const done=pipeline(zip,createWriteStream(join(out,'profiles.jsonl.gz')));
const rows=[];
let cell=0;
for(const m of sizes) for(const k of [2,4]) {
  const P=recipe(m,k);
  for(let rep=0;rep<200;rep++) {
    const seed=51000000+cell*1000+rep;
    for(const [order,T] of Object.entries(streams(P,seed))) {
      const n=T.length;
      assert.equal(n,504);
      const {J,F,C,K,u,nc,noCover,noPacking,multiple,H,coverH,fixedH}=classify(T,P,true);
      const greedy=a=>solve(a,P,n,{greedy:true,plan:false,profile:true});
      const first=greedy(T), last=greedy(Uint8Array.from(T).reverse());
      const E=first.profile,R=last.profile;
      assert.equal(first.K,K);
      assert.equal(last.K,K);
      assert.equal(u,480-m*K);
      assert.ok(concave(E)&&concave(R));
      const B=new Int32Array(k), left=new Int32Array(k);
      for(const c of P) ++B[c-65];
      for(const c of T) if(c!==88) ++left[c-65];
      for(let i=0;i<k;i++) left[i]-=K*B[i];
      const U=[], V=[];
      let tightened=0, peak=0, peakE=0, largestJump=0;
      for(let q=0;q<=n;q++) {
        let bound=0;
        for(let i=0;i<k;i++) bound+=Math.min(left[i],q*B[i]);
        U.push(Math.min((m-1)*q,bound));
        V.push(Math.max(E[q],R[q],F[q],C[q]));
        if (U[q]<Math.min(u,(m-1)*q)) tightened++;
        assert.ok(V[q]<=J[q] && J[q]<=U[q]);
        if(q>=2) largestJump=Math.max(largestJump,J[q]-2*J[q-1]+J[q-2]);
        peak=Math.max(peak,J[q]-V[q]);
        peakE=Math.max(peakE,J[q]-E[q]);
      }
      assert.equal(!!largestJump,nc);
      if (!noPacking) assert.equal(peak,0);
      if (order!=='skew') assert.equal(tightened,0);
      const q=60;
      const v=solve(T,P,q);
      checkPlan(T,P,q,v);
      assert.equal(v.L,J[q]);
      const row={m,k,recipe:P.toString(),rep,seed,order,n,K,u,multiple:+multiple,
        noCover:+noCover,noPacking:+noPacking,nonconcave:+nc,largestJump,
        H,coverH,fixedH,Q:J.indexOf(u),QE:E.indexOf(u),QR:R.indexOf(u),
        peak,peakE,tightened,q,optimal:J[q],early:E[q],late:R[q],fixed:F[q],cover:C[q],
        best:V[q],bound:U[q],simple:Math.min(u,(m-1)*q),gainE:J[q]-E[q],gain:J[q]-V[q]};
      if(!rows.length) rows.push(Object.keys(row).join(','));
      rows.push(Object.values(row).join(','));
      // Afterwards all six curves equal u. Drop their constant tails.
      const stop=Math.max(...[J,F,C,E,R,U].map(v=>v.indexOf(u)))+1;
      const save={seed,order,u};
      for (const [key,vv] of Object.entries({J,E,R,F,C,U})) save[key]=Array.from(vv.slice(0,stop));
      if (!zip.write(JSON.stringify(save)+'\n')) await once(zip,'drain');
    }
  }
  console.log('Completed',P.toString(),rows.length-1);
  cell++;
}
zip.end();
await done;
assert.equal(rows.length,7201);
writeFileSync(join(out,'batches.csv'),rows.join('\n')+'\n');
