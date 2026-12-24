import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {solve} from './solvers.mjs';
import {conveyor, mixed} from './inputs.mjs';
import {checkPlan} from './validate.mjs';

const out = process.argv[2] ?? 'run';
mkdirSync(out, {recursive: true});
const save = (name, rows) => writeFileSync(join(out, name + '.csv'),
  rows.map(row => row.join(',')).join('\n') + '\n');

function bounds(T, P, K) {
  const B = new Int32Array(256), R = new Int32Array(256);
  for (const c of P) ++B[c];
  for (const c of T) ++R[c];
  const types = [...new Set(P)];
  for (const c of types) {
    R[c] -= K * B[c];
    assert.ok(R[c] >= 0);
  }
  return q => Math.min(q * (P.length - 1),
    types.reduce((sum, c) => sum + Math.min(R[c], q * B[c]), 0));
}

function paired(T, P, cap) {
  const J = solve(T, P, cap, {profile: true, plan: false});
  const G = solve(T, P, cap, {profile: true, plan: false, greedy: true});
  const U = bounds(T, P, J.K);
  assert.equal(J.K, G.K);
  assert.equal(J.u, G.u);
  for (let q = 0; q <= cap; ++q) {
    assert.ok(G.profile[q] <= J.profile[q] && J.profile[q] <= U(q));
    if (q > 0) {
      assert.ok(J.profile[q] >= J.profile[q - 1]);
      assert.ok(G.profile[q] >= G.profile[q - 1]);
    }
  }
  for (const greedy of [false, true]) {
    const s = solve(T, P, 1, {greedy});
    checkPlan(T, P, 1, s);
    assert.equal(s.K, J.K);
    assert.equal(s.L, (greedy ? G : J).profile[1]);
  }
  return {K: J.K, u: J.u, g: G.profile, j: J.profile, U};
}

const main = [['seed','order','n','K','u','q','greedy','joint','bound','gain']];
const slots = [['seed','order','K','u','greedy_slots','joint_slots']];
const directions = [['seed','order','q','earliest','latest','joint','gain_over_better']];
const P = Buffer.from('AABC');
const grid = [0, 1, ...Array.from({length: 60}, (_, j) => (j + 1) * 25)];
for (let rep = 0; rep < 100; ++rep) {
  const seed = 20261218 + rep;
  const streams = conveyor(P, 1000, 100, seed);
  for (const [order, T] of Object.entries(streams)) {
    // q = 4000 is a safe upper bound. The DP only iterates through u.
    const {K, u, g, j, U} = paired(T, P, 4000);
    if (order === 'grouped') assert.equal(K, 1000);
    assert.equal(u, 4000 - 4 * K);
    assert.equal(g[u], u);
    assert.equal(j[u], u);
    const qG = g.indexOf(u), qJ = j.indexOf(u);
    assert.ok(qJ >= 0 && qJ <= qG);
    slots.push([seed, order, K, u, qG, qJ]);
    for (const q of grid) main.push([seed, order, T.length, K, u, q, g[q], j[q], U(q), j[q]-g[q]]);
    // Check a full reconstructed plan, independent of the value-only sweep.
    for (const greedy of [false, true]) {
      const r = solve(T, P, 750, {greedy});
      checkPlan(T, P, 750, r);
      assert.equal(r.K, K);
      assert.equal(r.L, (greedy ? g : j)[750]);
    }
    // A sensitivity check. Earliest finish on the reversal gives latest
    // start in the original order. Reflection preserves disjointness.
    const reversed = T.slice().reverse();
    const late = solve(reversed, P, 750, {greedy: true});
    checkPlan(reversed, P, 750, late);
    assert.equal(late.K, K);
    assert.ok(late.L <= j[750]);
    directions.push([seed, order, 750, g[750], late.L, j[750], j[750] - Math.max(g[750], late.L)]);
  }
  if ((rep + 1) % 10 === 0) console.log('Completed conveyor replicates:', rep + 1);
}
save('conveyor', main);
save('slots', slots);
save('directions', directions);

const short = [['recipe','n','seed','K','g1','j1','q','greedy','joint','bound']];
let cell = 0;
for (const recipe of ['AABC', 'ABCD', 'AABBCCDD']) {
  const P = Buffer.from(recipe);
  for (const n of [16, 32, 64, 128]) {
    const q = n / 8;
    for (let rep = 0; rep < 2000; ++rep) {
      const seed = 30000000 + cell * 2000 + rep;
      const T = mixed(P, n / P.length, seed);
      const {K, g, j, U} = paired(T, P, q);
      short.push([recipe, n, seed, K, g[1], j[1], q, g[q], j[q], U(q)]);
    }
    ++cell;
  }
}
save('short', short);
console.log('Completed short batches:', short.length - 1);
