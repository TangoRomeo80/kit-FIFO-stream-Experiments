// Full plan using Equation (17), with a radix of n+1 for lexicographic scores.
// Same one-byte action table as the scalar solver for these small recipes.
export function pairPlan(p,q) {
  const {n,m,base,left}=p;
  if (m>255) throw Error('One-byte trace requires m <= 255');
  let old=new Float64Array(base), row=new Float64Array(base);
  const trace=new Uint8Array(n*q), deque=new Int32Array(n);
  for(let t=1;t<=n;t++) old[t]=t-left[t]===m?base+old[t-m]:old[t-1];
  for(let h=1;h<=q;h++) {
    let head=0,tail=0;
    const offset=(h-1)*n;
    for(let t=1;t<=n;t++) {
      const i=t-1,lo=Math.max(left[t],t-m+1);
      while(tail>head && old[deque[tail-1]]-deque[tail-1]<=old[i]-i) --tail;
      deque[tail++]=i;
      while(head<tail && deque[head]<lo) ++head;
      let v=row[i],action=0;
      if(t-left[t]===m && base+row[t-m]>v) {
        v=base+row[t-m]; action=1;
      }
      if(head<tail) {
        const j=deque[head],x=t+old[j]-j;
        if(x>v) {v=x;action=t-j+1;}
      }
      row[t]=v;trace[offset+i]=action;
    }
    [row,old]=[old,row];
  }
  const complete=[],partial=[];
  let h=q,t=n;
  while(t) {
    const d=h?trace[(h-1)*n+t-1]:(t-left[t]===m?1:0);
    if (!d) --t;
    else if(d===1) {complete.push([t-m,t-1]);t-=m;}
    else {partial.push([t-d+1,t-1]);t-=d-1;--h;}
  }
  return {K:Math.floor(old[n]/base),L:old[n]%base,
    complete:complete.reverse(),partial:partial.reverse()};
}
