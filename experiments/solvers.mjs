// One byte per part type. Returned endpoints are zero-based and inclusive.
// Prefix boundaries t refer to T[0..t-1]. Avoid allocations inside a DP row.

function prepare(T, P) {
  const n = T.length, m = P.length;
  const B = new Int32Array(256), C = new Int32Array(256);
  const E = new Uint8Array(n + 1);
  const F = new Int32Array(n + 1), lower = new Int32Array(n + 1);
  for (const c of P) B[c]++;
  let a = 0, s = 0, usable = 0;
  for (let t = 1; t <= n; ++t) {
    const c = T[t - 1];
    if (B[c]) ++usable;
    ++C[c];
    while (C[c] > B[c]) --C[T[a++]];
    E[t] = +(t - a === m);
    F[t] = E[t] ? F[t - m] + 1 : F[t - 1];
    if (F[t] > F[t - 1]) s = t;
    lower[t] = Math.max(a, s);
  }
  return {n, m, B, E, F, lower, K: F[n], u: usable - m * F[n]};
}

function pack({m, E}, start, end, complete) {
  // Half-open scan range [start,end), empty when start == end.
  for (let t = start + m; t <= end; ++t) {
    if (E[t]) {
      complete.push([t - m, t - 1]);
      t += m - 1;
    }
  }
}

function fixGreedy(p, complete) {
  // The jumps of F are exactly the earliest-finish packing's end boundaries.
  // At a covered position t-1 the partial window is empty. In a free
  // run, s_t already equals the preceding fixed kit's end boundary.
  for (let t = 1; t <= p.n; ++t) {
    if (p.F[t] === p.F[t - 1]) continue;
    if (complete) complete.push([t - p.m, t - 1]);
    for (let j = t - p.m + 1; j <= t; ++j) p.lower[j] = j;
  }
}

function single(p, greedy, result) {
  const {n, m, K, F, E, lower} = p;
  let left = 0, right = 0;
  const G = greedy ? null : new Int32Array(n + 1);
  if (!greedy) {
    for (let j = n - 1; j >= 0; --j) {
      G[j] = j + m <= n && E[j + m] ? 1 + G[j + m] : G[j + 1];
    }
  }
  for (let t = 1; t <= n; ++t) {
    if ((greedy || F[t] + G[t] === K) && t - lower[t] > right - left) {
      left = lower[t];
      right = t;
    }
  }
  result.L = right - left;
  if (result.partial) {
    if (result.L) result.partial.push([left, right - 1]);
    if (!greedy) {
      pack(p, 0, left, result.complete);
      pack(p, right, n, result.complete);
    }
  }
}

function rows(p, q, greedy, result) {
  const {n, m, F, E, lower} = p;
  let prev = new Int32Array(n + 1), row = new Int32Array(n + 1);
  const Q = new Int32Array(n);
  // 0 skips a part, 1 ends a complete kit, d+1 ends a partial of length d.
  const Cell = m <= 255 ? Uint8Array : Uint32Array;
  const trace = result.partial ? new Cell(q * n) : null;
  for (let h = 1; h <= q; ++h) {
    let front = 0, back = 0;
    const offset = (h - 1) * n;
    for (let t = 1; t <= n; ++t) {
      const i = t - 1, v = prev[i] - i;
      while (front < back) {
        const j = Q[back - 1];
        if (prev[j] - j > v) break;
        --back;
      }
      Q[back++] = i;
      while (front < back && Q[front] < lower[t]) ++front;
      let best = greedy || F[i] === F[t] ? row[i] : -1;
      let action = 0;
      if (!greedy && E[t] && row[t - m] > best) {
        best = row[t - m];
        action = 1;
      }
      if (front < back) {
        const j = Q[front], candidate = t + prev[j] - j;
        if (candidate > best) {
          best = candidate;
          action = t - j + 1;
        }
      }
      row[t] = best;
      if (trace) trace[offset + i] = action;
    }
    if (result.profile) result.profile[h] = row[n];
    [prev, row] = [row, prev];
  }
  result.L = prev[n];
  if (!trace) return;
  let h = q, t = n;
  while (h && t) {
    const action = trace[(h - 1) * n + t - 1];
    if (action === 0) --t;
    else if (action === 1) {
      result.complete.push([t - m, t - 1]);
      t -= m;
    } else {
      result.partial.push([t - action + 1, t - 1]);
      t -= action - 1;
      --h;
    }
  }
  result.partial.reverse();
  if (!greedy) {
    const prefix = [];
    pack(p, 0, t, prefix);
    result.complete = prefix.concat(result.complete.reverse());
  }
}

// With profile=true collect all slot values from one run. The normal
// plan-producing call uses Algorithm 2 for q=1 and Algorithm 3 otherwise.
export function solve(T, P, q, {greedy = false, plan = true, profile = false} = {}) {
  if (!(T instanceof Uint8Array && P instanceof Uint8Array && P.length &&
        Number.isSafeInteger(q) && q >= 0)) throw new RangeError('Invalid batch, recipe or capacity');
  const p = prepare(T, P);
  const {n, u, K, B} = p;
  const result = {K, L: 0, u};
  if (plan) Object.assign(result, {complete: [], partial: []});
  if (profile) result.profile = new Int32Array(q + 1);
  if (q === 0 || u === 0 || (q >= u && !profile && q !== 1)) {
    if (q >= u) result.L = u;
    if (plan) {
      pack(p, 0, n, result.complete);
      if (result.L) {
        let k = 0;
        for (let j = 0; j < n; ++j) {
          if (k < K && j === result.complete[k][0]) j = result.complete[k++][1];
          else if (B[T[j]]) result.partial.push([j, j]);
        }
      }
    }
    return result;
  }
  if (greedy) fixGreedy(p, result.complete);
  if (q === 1 && !profile) single(p, greedy, result);
  else {
    rows(p, Math.min(q, u), greedy, result);
    if (profile && q > u) result.profile.fill(u, u + 1);
  }
  return result;
}
