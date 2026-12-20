/**
 * Deterministic 32-bit FNV-1a hash to normalize numeric or string seeds.
 */
export function hashSeed(input) {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return (input >>> 0) || 0x9e3779b9;
  }
  const str = String(input ?? 'alpine-sim');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) || 0x9e3779b9;
}

/**
 * Core mulberry32 PRNG returning a float in [0, 1).
 */
export function mulberry32(seed) {
  let a = hashSeed(seed);
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rich deterministic RNG helper for course generation and race physics.
 */
export function createRng(seed) {
  const baseSeed = hashSeed(seed);
  const nextRaw = mulberry32(baseSeed);

  return {
    seed: baseSeed,
    next: nextRaw,
    range(min, max) {
      return min + nextRaw() * (max - min);
    },
    int(min, max) {
      return Math.floor(min + nextRaw() * (max - min + 1));
    },
    chance(probability) {
      return nextRaw() < probability;
    },
    pick(array) {
      if (!array || array.length === 0) return undefined;
      return array[Math.floor(nextRaw() * array.length)];
    },
    gaussian(mean = 0, stdDev = 1) {
      const u1 = Math.max(1e-12, nextRaw());
      const u2 = nextRaw();
      const z0 = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
      return mean + z0 * stdDev;
    },
    fork(label) {
      return createRng(`${baseSeed}:${label}`);
    },
  };
}
