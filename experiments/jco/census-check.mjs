// Recount the binary census without paper solvers, price transforms or H scores.
// Every position in a census word is usable. Bits in the mask denote B.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const dir=process.argv[2]??'run-jco';
const n=17, stride=n+1;
const census=readFileSync(join(dir,'census.csv'),'utf8').trim().split(/\r?\n/).slice(1);
assert.equal(census.length,11);
let total=0,visited=0;
const lines=[];
lines.push('recipe,words,packings,multiple,noCover,noPacking,nonconcave,noComplete,maxMinimax');
for(const line of census) {
  const [recipe,...values]=line.split(',');
  const [m,length,words,...expected]=values.map(Number);
  const cap=recipe.split('B').length-1;
  assert.equal(length,n);assert.equal(words,1<<n);
  let multiple=0,noCover=0,noPacking=0,nonconcave=0,noComplete=0,packings=0,maxMinimax=0;
  const width=new Int8Array(stride),count=new Int8Array(stride),blocked=new Int8Array(stride);
  const dp=new Int8Array(stride*stride),lengths=new Int8Array(stride),J=new Int8Array(stride);
  const pool=[];
  for(let word=0;word<words;word++) {
    for(let i=n-1;i>=0;--i){
      let a=0,b=0,t=i;
      for(;t<n;t++){
        if((word>>>t)&1)b++;else a++;
        if(a>m-cap||b>cap) break;
      }
      width[i]=t-i;
      count[i]=Math.max(count[i+1],width[i]===m?1+count[i+m]:0);
    }
    const K=count[0],u=n-m*K;
    if(!K) noComplete++;
    let size=0;
    J.fill(0);
    function evaluate(){
      const p=pool[size]??(pool[size]=new Int8Array(stride));size++;
      // Try every legal proper block, with no assumption of concavity.
      // A free feasible interval of length m would contradict maximality.
      for(let i=n-1;i>=0;--i) {
        const base=i*stride;
        let limit=0;
        while(limit<width[i] && !blocked[i+limit]) ++limit;
        assert.ok(limit<m);
        for(let q=1;q<=u;q++){
          let best=dp[base+stride+q];
          for(let d=1;d<=limit;d++) best=Math.max(best,d+dp[base+d*stride+q-1]);
          dp[base+q]=best;
        }
      }
      for(let q=1;q<=u;q++){p[q]=dp[q];J[q]=Math.max(p[q],J[q]);}
    }
    function choose(i,left){
      if(!left) {evaluate();return;}
      for(let a=i;a<=n-m*left && count[a]>=left;a++)if(width[a]===m && count[a+m]===left-1){
        blocked.fill(1,a,a+m);choose(a+m,left-1);blocked.fill(0,a,a+m);
      }
    }
    choose(0,K);packings+=size;if(size>1) multiple++;
    assert.ok(size>=1 && J[u]===u);
    let minimax=n;
    for(let j=0;j<size;j++){
      let loss=0;
      for(let q=1;q<=u;q++)loss=Math.max(loss,J[q]-pool[j][q]);
      minimax=Math.min(minimax,loss);
    }
    noPacking+=+(minimax>0);maxMinimax=Math.max(maxMinimax,minimax);
    let concave=true;
    lengths.fill(0);lengths[m]=K;
    for(let q=1;q<=u;q++) {
      const d=J[q]-J[q-1];
      if(q>1 && d>J[q-1]-J[q-2]) concave=false;
      if(d) lengths[d]++;
    }
    if(!concave)nonconcave++;
    // A common cover must use exactly the positive increments and K full
    // blocks. Test all possible arrangements of those block lengths.
    function arrange(i){
      if(i===n)return true;
      for(let d=width[i];d>0;--d)if(lengths[d]){
        lengths[d]--;
        if(arrange(i+d))return true;
        lengths[d]++;
      }
      return false;
    }
    if(!concave||minimax>0||!arrange(0))noCover++;
  }
  const result=[multiple,noCover,noPacking,nonconcave,noComplete];
  assert.deepEqual(result,expected,recipe);
  if(recipe==='AAABB'){assert.equal(packings,409116);assert.equal(maxMinimax,1);}
  visited+=packings;
  lines.push([recipe,words,packings,...result,maxMinimax].join(','));
  total+=words;
}
assert.equal(total,1441792);

writeFileSync(join(dir,'census-check.csv'),lines.join('\n')+'\n');
console.log('Verified',total,'word-recipe pairs across',visited,'maximum packings.');
