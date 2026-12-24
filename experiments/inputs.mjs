// Deterministic 32-bit generators. Each batch has its own seed. The two
// reorders start from the SAME grouped stream, not from one another.
export function generator(seed) {
  let state = seed >>> 0;
  return limit => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * limit);
  };
}

export function shuffle(data, rand, block = data.length) {
  for (let a = 0; a < data.length; a += block) {
    for (let j = Math.min(data.length, a + block) - 1; j > a; --j) {
      const k = a + rand(j - a + 1);
      [data[j], data[k]] = [data[k], data[j]];
    }
  }
  return data;
}

export function conveyor(P, kits, extras, seed) {
  const rand = generator(seed);
  const gaps = new Uint32Array(kits + 1);
  for (let j = 0; j < extras; ++j) gaps[rand(kits + 1)]++;
  const grouped = new Uint8Array(kits * P.length + extras);
  let pos = 0;
  for (let j = 0; j <= kits; ++j) {
    grouped.fill(88, pos, pos + gaps[j]); // X
    pos += gaps[j];
    if (j < kits) {
      grouped.set(shuffle(Uint8Array.from(P), rand), pos);
      pos += P.length;
    }
  }
  return {grouped, local: shuffle(grouped.slice(), rand, 16),
          global: shuffle(grouped.slice(), rand)};
}

export function mixed(P, kits, seed) {
  const T = new Uint8Array(P.length * kits);
  for (let j = 0; j < kits; ++j) T.set(P, j * P.length);
  return shuffle(T, generator(seed));
}
