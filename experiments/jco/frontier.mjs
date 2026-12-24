// Capacity-only verification. All input arrays use ASCII codes and all
// endpoint pairs are half open. No solver imports or charge identities.
import assert from 'node:assert/strict';
const val=(p,q)=>p[Math.min(q,p.length-1)];
const last=p=>p[p.length-1];
const regret=(J,p)=>J.reduce((r,v,q)=>Math.max(r,v-val(p,q)),0);
export const same=(a,b)=>last(a)===last(b) && regret(a,b)===0 && regret(b,a)===0;

// Enumerate how many trays to give each independent piece.
function join(a,b) {
  if(a.length===1) return b;
  if(b.length===1) return a;
  const out=new Int16Array(a.length+b.length-1);
  for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++){
    const v=a[i]+b[j];
    if(v>out[i+j]) out[i+j]=v;
  }
  return out;
}
// An inferior vector at every capacity cannot help in any later join.
// Equal profiles also have identical continuation values.
function offer(list,p) {
  for(let i=list.length-1;i>=0;--i) {
    const a=list[i]; assert.equal(last(a),last(p));
    if(!regret(p,a)) return;
    if(!regret(a,p)) list.splice(i,1);
  }
  list.push(p);
}
function product(A,B) {
  const out=[];
  for(const a of A)for(const b of B) offer(out,join(a,b));
  return out;
}
function envelope(arr) {
  const L=Math.max(...arr.map(x=>x.length));
  return Array.from({length:L},(_,i)=>Math.max(...arr.map(x=>val(x,i))));
}
function runProfiles(T,P,chosen,enumerate) {
  const n=T.length,m=P.length;
  const cap=new Int16Array(128);
  for(const c of P) ++cap[c];
  const fit=new Int16Array(n),K=new Int16Array(n+1);
  for(let i=n-1;i>=0;--i) {
    const spare=cap.slice();
    for(let j=i;j<n && --spare[T[j]]>=0;j++) ++fit[i];
    assert.ok(fit[i]>=1);
    K[i]=Math.max(K[i+1],fit[i]===m?1+K[i+m]:0);
  }
  const cache=new Map();
  function gap(i,j) {
    if(i===j) return [0];
    const id=i*(n+1)+j;
    if(cache.has(id)) return cache.get(id);
    // Backwards, test skipping this part and every proper block starting here.
    const row=[]; row[j]=[0];
    for(let a=j-1;a>=i;--a) {
      const dp=new Int16Array(j-a+1);
      const maxd=Math.min(j-a,m-1,fit[a]);
      for(let q=1;q<=j-a;++q){
        dp[q]=val(row[a+1],q);
        for(let d=1;d<=maxd;d++) dp[q]=Math.max(dp[q],d+val(row[a+d],q-1));
        if(dp[q]===j-a) { row[a]=dp.slice(0,q+1); break; }
      }
      assert.ok(row[a]);
    }
    cache.set(id,row[i]); return row[i];
  }
  let count=0;
  let profiles=[];
  // Explicitly visit each locally maximal-count selection. No pruning of
  // starts based on loss. K[i] certifies that the required count is reachable.
  function visit(i,k,p) {
    if(!k) {count++; offer(profiles,join(p,gap(i,n))); return;}
    for(let t=i;t<=n-k*m && K[t]>=k;t++) {
      if(fit[t]===m && K[t+m]===k-1) visit(t+m,k-1,join(p,gap(i,t)));
    }
  }
  // The extension may contain no breaks. For long runs retain only the
  // nondominated profiles per suffix. The first complete start determines
  // the free gap and the remaining suffix. A skip belongs inside the gap.
  const memo=new Map();
  function suffix(i) {
    if(memo.has(i)) return memo.get(i);
    const list=[],k=K[i];
    if(!k) list.push(gap(i,n));
    else for(let t=i;t<=n-k*m && K[t]>=k;t++) {
      if(fit[t]!==m || K[t+m]!==k-1) continue;
      const g=gap(i,t);
      for(const p of suffix(t+m)) offer(list,join(g,p));
    }
    assert.ok(list.length);
    memo.set(i,list);
    return list;
  }
  if(enumerate) visit(0,K[0],[0]);
  else profiles=suffix(0);
  assert.equal(chosen.length,K[0]);
  let p=[0],i=0;
  for(const t of chosen) {
    assert.ok(t>=i && fit[t]===m);
    p=join(p,gap(i,t));i=t+m;
  }
  return {profiles,count,witness:join(p,gap(i,n))};
}

export function verify(T,P,selected,enumerate=false) {
  let profiles=[[0]],w=[0],used=0,runs=0,local=0,longest=0,maxLocal=0,maxFront=0;
  let end=0;
  for(const i of selected) {
    assert.ok(Number.isInteger(i)&&i>=end&&i+P.length<=T.length);
    end=i+P.length;
  }
  for(let a=0;a<T.length;) {
    if(T[a]===88) {a++;continue;}
    let b=a;while(b<T.length && T[b]!==88) ++b;
    const x=selected.filter(t=>a<=t && t<b).map(t=>t-a);
    used+=x.length;
    const res=runProfiles(T.subarray(a,b),P,x,enumerate);
    profiles=product(profiles,res.profiles);
    w=join(w,res.witness);
    maxLocal=Math.max(maxLocal,res.count);
    maxFront=Math.max(maxFront,profiles.length);
    local+=res.count;runs++;longest=Math.max(longest,b-a);a=b;
  }
  assert.equal(used,selected.length);
  const J=envelope(profiles);

  const losses=profiles.map(p=>regret(J,p)),exact=Math.min(...losses);
  const best60=Math.min(...profiles.map((p,i)=>losses[i]===exact?val(J,60)-val(p,60):Infinity));
  const gap60=val(J,60)-val(w,60);
  assert.equal(regret(J,w),exact);
  assert.ok(best60<=gap60 && gap60<=exact);
  return {J,exact,gap60,best60,runs,local,longest,maxLocal,maxFront};
}
