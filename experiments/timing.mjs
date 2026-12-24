import assert from 'node:assert/strict';
import os from 'node:os';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {solve} from './solvers.mjs';
import {conveyor, mixed, generator, shuffle} from './inputs.mjs';
import {checkPlan} from './validate.mjs';

const out = process.argv[2] ?? 'run';
mkdirSync(out, {recursive: true});
const machine = {
  processor: os.cpus()[0].model.trim(), logicalCPUs: os.cpus().length,
  memoryBytes: os.totalmem(), os: os.version(), release: os.release(),
  architecture: os.arch(), node: process.version, v8: process.versions.v8,
  timer: 'process.hrtime.bigint', warmupsPerCell: 3, measuredPairsPerCell: 11
};
const data = [['n','q','seed','first','K','u','greedy','joint','greedy_ns','joint_ns']];
const P = Buffer.from('AABC');
const rand = generator(191225);
const cells = [];
for (const n of [1000, 10000, 100000, 1000000]) {
  for (const q of [1, 4, 16, 64]) cells.push([n, q]);
}
cells.push([4100, 750]);

// Exercise all four main code paths before entering the timing protocol.
const initial = mixed(P, 1000, 10001);
for (let i = 0; i < 40; ++i) {
  for (const greedy of [false, true]) {
    solve(initial, P, 1, {greedy});
    solve(initial, P, 4, {greedy});
  }
}
function measured(T, q, greedy) {
  const start = process.hrtime.bigint();
  const answer = solve(T, P, q, {greedy});
  const ns = Number(process.hrtime.bigint() - start);
  return {answer, ns};
}
for (let rep = -machine.warmupsPerCell; rep < machine.measuredPairsPerCell; ++rep) {
  for (const [n, q] of shuffle(cells.slice(), rand)) {
    const seed = 40000000 + 100 * n + rep;
    const T = n === 4100 ? conveyor(P, 1000, 100, seed).global : mixed(P, n / 4, seed);
    const firstGreedy = rep % 2 === 0;
    const first = measured(T, q, firstGreedy);
    const second = measured(T, q, !firstGreedy);
    const [G, J] = firstGreedy ? [first, second] : [second, first];
    checkPlan(T, P, q, G.answer);
    checkPlan(T, P, q, J.answer);
    assert.equal(G.answer.K, J.answer.K);
    assert.ok(G.answer.L <= J.answer.L && J.answer.u > q);
    if (rep >= 0) data.push([n, q, seed, firstGreedy ? 'greedy' : 'joint',
      J.answer.K, J.answer.u, G.answer.L, J.answer.L, G.ns, J.ns]);
  }
  console.log(rep < 0 ? 'Warm-up' : 'Timed round', rep + 1);
}
writeFileSync(join(out, 'timing.csv'), data.map(r => r.join(',')).join('\n') + '\n');
writeFileSync(join(out, 'machine.json'), JSON.stringify(machine, null, 2) + '\n');
