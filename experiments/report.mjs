// Rebuild the numbers used by LaTeX from the observed data, without
// rerunning the machine-dependent timing study.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const out = process.argv[2] ?? 'run';
function read(name, expected) {
  const [header, ...data] = readFileSync(join(out, name + '.csv'), 'utf8').trim().split(/\r?\n/);
  assert.equal(data.length, expected);
  const keys = header.split(',');
  return data.map(line => {
    const values = line.split(',');
    assert.equal(keys.length, values.length);
    return Object.fromEntries(values.map((x, i) => [keys[i], Number.isFinite(+x) ? +x : x]));
  });
}
const sum = a => a.reduce((s, x) => s + x, 0);
const mean = a => sum(a) / a.length;
const sd = a => {
  const m = mean(a);
  return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1));
};
const avg = (rows, col) => mean(rows.map(r => r[col]));
const fmt = (x, places = 2) =>
  (Math.round(x * 10 ** places) / 10 ** places).toFixed(places);
const quantile = (a, p) => {
  const b = a.slice().sort((a, b) => a - b);
  const pos = p * (b.length - 1), k = Math.floor(pos);
  return b[k] + (pos - k) * (b[Math.ceil(pos)] - b[k]);
};
const main = read('conveyor', 18600), slots = read('slots', 300);
const short = read('short', 24000), timings = read('timing', 187);
const directions = read('directions', 300);
const orders = ['local', 'global'];
const tex = ['% Generated from the per-batch CSV files by experiments/report.mjs.'];
const table = (key, lines) => tex.push('\\newcommand{\\' + key + '}{%', ...lines, '}');
const line = cells => cells.join(' & ') + ' \\\\';

const records = new Map();
for (const r of main) {
  assert.equal(r.gain, r.joint - r.greedy);
  assert.ok(0 <= r.gain && r.joint <= r.bound);
  const key = r.order + r.q;
  if (!records.has(key)) records.set(key, []);
  records.get(key).push(r);
}
const recovery = [];
for (const order of orders) {
  const bySeed = slots.filter(r => r.order === order);
  const dir = directions.filter(r => r.order === order);
  const saved = bySeed.map(r => r.greedy_slots - r.joint_slots);
  const gain = dir.map(r => r.gain_over_better);
  console.log(order, {K: avg(bySeed, 'K'), sdK: sd(bySeed.map(r => r.K)),
    slotsG: avg(bySeed,'greedy_slots'), slotsJ: avg(bySeed,'joint_slots'),
    saved: mean(saved), sdSaved: sd(saved), minSaved: Math.min(...saved),
    maxSaved: Math.max(...saved), betterGain: mean(gain), sdBetter: sd(gain),
    improvedOverBetter: gain.filter(x => x > 0).length});
  if (order === 'global') recovery.push('\\addlinespace');
  for (const q of [250, 500, 750, 1000, 1250, 1500]) {
    const rows = records.get(order + q);
    assert.equal(rows.length, 100);
    const gc = avg(rows,'greedy'), jc = avg(rows,'joint'), delta = avg(rows,'gain');
    const reduction = 100 * delta / mean(rows.map(r => r.n - 4 * r.K - r.greedy));
    const label = q === 250 ? (order === 'local' ? 'Local' : 'Global') : '';
    recovery.push(line([label, q, fmt(gc), fmt(jc),
      '\\(' + fmt(delta) + '\\pm' + fmt(sd(rows.map(r => r.gain))) + '\\)',
      fmt(avg(rows,'bound') - jc), fmt(reduction)]));
  }
  // At these capacities all observed plans satisfy the singleton bound
  // at equality. Check both policies for every reported replicate.
  const q0 = order === 'local' ? 750 : 1000;
  for (const r of records.get(order + q0)) {
    const s = bySeed.find(s => s.seed === r.seed);
    assert.equal(q0 + r.u - r.joint, s.joint_slots);
    assert.equal(q0 + r.u - r.greedy, s.greedy_slots);
  }
}
table('RecoveryRows', recovery);
const plot = ['q local global localPct globalPct'];
for (let q = 0; q <= 1500; q += 25) {
  const cells = orders.map(o => records.get(o + q));
  plot.push([q, ...cells.map(r => fmt(avg(r, 'gain'))),
    ...cells.map(r => r.filter(x => x.gain > 0).length)].join(' '));
}
writeFileSync(join(out, 'capacity.dat'), plot.join('\n') + '\n');

const shortResults = [];
for (const n of [16, 32, 64, 128]) {
  const one = [], many = [];
  for (const recipe of ['AABC','ABCD','AABBCCDD']) {
    const rows = short.filter(r => r.n === n && r.recipe === recipe);
    assert.equal(rows.length, 2000);
    one.push(fmt(rows.filter(r => r.j1 > r.g1).length / 20));
    many.push(fmt(rows.filter(r => r.joint > r.greedy).length / 20));
    console.log(recipe, n, 'mean gains', mean(rows.map(r => r.j1 - r.g1)),
      mean(rows.map(r => r.joint - r.greedy)));
  }
  shortResults.push(line([n, ...one, n / 8, ...many]));
}
table('ShortRows', shortResults);

function timeCell(n, q) {
  const rows = timings.filter(r => r.n === n && r.q === q);
  assert.equal(rows.length, 11);
  return ['greedy_ns', 'joint_ns'].map(key => {
    const values = rows.map(r => r[key] / 1e6);
    const med = quantile(values, 0.5);
    console.log('ms', n, q, key, [0.25, 0.5, 0.75].map(p => quantile(values, p)));
    return fmt(med, n <= 10000 ? 3 : 2);
  });
}
const timeResults = [1000, 10000, 100000, 1000000].map(n =>
  line(['\\(10^' + Math.log10(n) + '\\)', ...[1,4,16,64].flatMap(q => timeCell(n, q))]));
timeCell(4100, 750);
table('TimingRows', timeResults);

// Size the buffer for an integer count of fully recovered batches.
// Ties at the threshold can cover more batches than the target.
const sizing = [];
for (const order of orders) {
  const sample = slots.filter(r => r.order === order);
  assert.equal(sample.length, 100);
  assert.equal(new Set(sample.map(r => r.seed)).size, sample.length);
  const needs = ['greedy_slots', 'joint_slots'].map(key =>
    sample.map(r => r[key]).sort((a, b) => a - b));
  const attained = (a, q) => a.filter(x => x <= q).length;
  const fixed = records.get(order + 1000);
  for (const [i, policy] of ['greedy', 'joint'].entries()) {
    for (const r of fixed) {
      const threshold = sample.find(s => s.seed === r.seed)[policy + '_slots'];
      assert.equal(r[policy] === r.u, threshold <= r.q);
    }
    const a = needs[i], roundedMean = Math.ceil(mean(a));
    console.log(order, policy, {at1000: attained(a, 1000), roundedMean,
      atRoundedMean: attained(a, roundedMean)});
  }
  if (order === 'global') sizing.push('\\addlinespace');
  for (const target of [90, 95, 100]) {
    const [g, j] = needs.map(a => {
      const q = a[target - 1];
      assert.ok(attained(a, q) >= target && attained(a, q - 1) < target);
      return q;
    });
    assert.ok(j <= g);
    const label = target === 90 ? (order === 'local' ? 'Local' : 'Global') : '';
    sizing.push(line([label, target, g, j, g - j]));
  }
}
table('SizingRows', sizing);
writeFileSync(join(out, 'tables.tex'), tex.join('\n') + '\n');
