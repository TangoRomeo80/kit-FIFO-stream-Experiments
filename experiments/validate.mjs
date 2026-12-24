import assert from 'node:assert/strict';
import {solve} from './solvers.mjs';
import {generator} from './inputs.mjs';
import {pathToFileURL} from 'node:url';

export function checkPlan(T, P, q, answer) {
  const {K, L, complete, partial} = answer;
  assert.equal(complete.length, K);
  assert.ok(partial.length <= q);
  const B = new Int32Array(256), counts = new Int32Array(256);
  const occupied = new Uint8Array(T.length);
  for (const c of P) B[c]++;
  let covered = 0;
  for (const list of [complete, partial]) {
    for (const [a, b] of list) {
      assert.ok(0 <= a && a <= b && b < T.length);
      if (list === complete) assert.equal(b - a + 1, P.length);
      else {
        assert.ok(b - a + 1 < P.length);
        covered += b - a + 1;
      }
      for (let j = a; j <= b; ++j) {
        assert.ok(!occupied[j] && ++counts[T[j]] <= B[T[j]]);
        occupied[j] = 1;
      }
      for (let j = a; j <= b; ++j) counts[T[j]] = 0;
    }
  }
  assert.equal(covered, L);
}

// Independent enumeration. Consume a fresh multiset at each possible
// start. Enumerate plans by skipping a position or taking a legal block.
// Restrict a second tally to plans containing every earliest-finish kit.
function enumerate(T, P, cap) {
  const n = T.length, ends = Array.from({length: n}, () => []);
  const fixed = new Set();
  let firstFree = 0;
  for (let i = 0; i < n; ++i) {
    const remaining = Array.from(P);
    for (let j = i; j < n; ++j) {
      const k = remaining.indexOf(T[j]);
      if (k < 0) break;
      remaining.splice(k, 1);
      ends[i].push(j + 1);
      if (!remaining.length && i >= firstFree) {
        fixed.add(i);
        firstFree = j + 1;
      }
    }
  }
  const best = Array(cap + 1).fill(-1), greedy = Array(cap + 1).fill(-1);
  let K = -1;
  function walk(i, c, h, score, matched) {
    if (i === n) {
      if (c > K) { K = c; best.fill(-1); }
      if (c === K) best[h] = Math.max(best[h], score);
      if (matched === fixed.size) greedy[h] = Math.max(greedy[h], score);
      return;
    }
    walk(i + 1, c, h, score, matched);
    for (const t of ends[i]) {
      if (t - i === P.length) walk(t, c + 1, h, score, matched + Number(fixed.has(i)));
      else if (h < cap) walk(t, c, h + 1, score + t - i, matched);
    }
  }
  walk(0, 0, 0, 0, 0);
  for (const list of [best, greedy]) {
    for (let h = 1; h <= cap; ++h) list[h] = Math.max(list[h], list[h - 1]);
  }
  assert.equal(K, fixed.size);
  return {K, best, greedy, fixed: Array.from(fixed)};
}

// Section 5.2. Use the independent optimum for every tested capacity.
// An unreached full-recovery threshold is above the tested range.
function checkTrayRule(T, P, K, values, greedy) {
  let u = -K * P.length;
  for (const c of T) if (P.includes(c)) ++u;
  const firstFull = values.indexOf(u);
  const Q = firstFull < 0 ? Infinity : firstFull;
  for (let q = 0; q < values.length; ++q) {
    assert.equal(values.indexOf(values[q]), Math.min(q, Q));
    if (q === 0) continue;
    const increase = values[q] - values[q - 1];
    if (q <= Q) assert.ok(increase >= 1 && increase <= P.length - 1);
    else assert.equal(increase, 0);
  }
  const p = Math.min(values.length - 1, Q);
  const plan = solve(T, P, p, {greedy});
  checkPlan(T, P, p, plan);
  assert.equal(plan.K, K);
  assert.equal(plan.L, values.at(-1));
  assert.equal(plan.partial.length, p);
}

function testAll() {
  const cap = 3;
  let cases = 0;
  const designs = [['AABC', 'ABCX', 8],
    ...['A', 'AA', 'AB', 'ABC', 'ABCD', 'AABBCCDD'].map(p => [p, 'ABCDX', 5])];
  for (const [recipe, alphabet, length] of designs) {
    const P = Buffer.from(recipe);
    function test(word) {
      const T = Buffer.from(word), oracle = enumerate(T, P, cap);
      for (const greedy of [false, true]) {
        const expected = greedy ? oracle.greedy : oracle.best;
        checkTrayRule(T, P, oracle.K, expected, greedy);
        const profile = solve(T, P, cap, {greedy, profile: true, plan: false});
        assert.equal(profile.K, oracle.K);
        assert.deepEqual(Array.from(profile.profile), expected);
        for (let q = 0; q <= cap; ++q) {
          const r = solve(T, P, q, {greedy});
          checkPlan(T, P, q, r);
          assert.equal(r.K, oracle.K);
          assert.equal(r.L, expected[q], JSON.stringify({word, recipe, q, greedy}));
          if (greedy) assert.deepEqual(r.complete.map(([i]) => i), oracle.fixed);
        }
      }
      ++cases;
      if (word.length < length) for (const c of alphabet) test(word + c);
    }
    test('');
  }
  console.log('Exhaustive checks passed:', cases, 'batch/recipe pairs,', cases * (cap + 1), 'paired comparisons');
}

// A separate suffix DP enumerates ALL possible lengths without prefix
// packing, moving windows or a deque. Lexicographic value encoded in base n+1.
function suffixOracle(T, P, q, greedy) {
  const n = T.length, m = P.length, radix = n + 1;
  const maxLength = new Int32Array(n), fixed = new Set();
  let first = 0;
  for (let i = 0; i < n; ++i) {
    const bag = Array.from(P);
    for (let t = i; t < n; ++t) {
      const j = bag.indexOf(T[t]);
      if (j === -1) break;
      bag.splice(j, 1);
      ++maxLength[i];
    }
    if (maxLength[i] === m && i >= first) { fixed.add(i); first = i + m; }
  }
  const table = [];
  for (let h = 0; h <= q; ++h) {
    const row = new Int32Array(n + 1);
    for (let i = n - 1; i >= 0; --i) {
      row[i] = row[i + 1];
      if (maxLength[i] === m && (!greedy || fixed.has(i))) {
        row[i] = Math.max(row[i], radix + row[i + m]);
      }
      for (let d = 1; h && d <= maxLength[i] && d < m; ++d) {
        row[i] = Math.max(row[i], d + table[h - 1][i + d]);
      }
    }
    table.push(row);
  }
  return table.map(row => [Math.floor(row[0] / radix), row[0] % radix]);
}

function testRandom() {
  const rand = generator(712345);
  for (let k = 0; k < 1000; ++k) {
    const types = 1 + rand(5);
    const P = Uint8Array.from({length: 1 + rand(16)}, () => rand(types));
    const T = Uint8Array.from({length: rand(101)}, () => rand(types + k % 2));
    const q = 4 + rand(20);
    for (const greedy of [false, true]) {
      const expected = suffixOracle(T, P, q, greedy);
      checkTrayRule(T, P, expected[0][0], expected.map(pair => pair[1]), greedy);
      const r = solve(T, P, q, {greedy, profile: true});
      checkPlan(T, P, q, r);
      for (let h = 0; h <= q; ++h) assert.deepEqual([r.K, r.profile[h]], expected[h]);
      const s = solve(T, P, 1, {greedy});
      checkPlan(T, P, 1, s);
      assert.deepEqual([s.K, s.L], expected[1]);
    }
  }
  console.log('Independent suffix DP checks passed: 1000 pairs');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  testAll();
  testRandom();
}
