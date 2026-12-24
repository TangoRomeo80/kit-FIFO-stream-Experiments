// The CSV files use plain, comma-free fields and zero-based starts.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sizes} from './policies.mjs';
export function read(dir,filename) {
  const [h,...rows]=readFileSync(join(dir,filename+'.csv'),'utf8').trimEnd().split(/\r?\n/);
  const cols=h.split(',');
  return rows.map(s=>{
    const row=s.split(',');
    assert.equal(cols.length,row.length);
    return Object.fromEntries(row.map((v,i)=>[cols[i],v===''||!Number.isFinite(+v)?v:+v]));
  });
}
export function save(dir,name,rows) {
  const keys=Object.keys(rows[0]);
  const lines=rows.map(x=>keys.map(k=>x[k]??'').join(','));
  writeFileSync(join(dir,name+'.csv'),[keys.join(','),...lines].join('\n')+'\n');
}
export const key=x=>[x.m,x.k,x.seed,x.order,x.n].join('/');
export function design(m,block,warm=false) {
  const rows=[];
  for(const k of [2,4]) for(let j=0;j<10;j++) {
    const seed=(warm?91000000:51000000)+1000*(2*(sizes.indexOf(m)+1)+(k===4))+10*block+j;
    for(const order of ['local','global','skew']) rows.push({m,k,n:504,seed,order});
  }
  return rows;
}
export const stress=[143,575,1151,1920,7680,15360];
export function extra(n,rep) {
  assert.ok(stress.includes(n));
  return n<1920?{m:5,k:2,n,seed:0,order:'copies'}:
    {m:8,k:4,n,seed:81800000+n+rep,order:'long'};
}
