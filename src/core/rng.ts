/**
 * Seeded pseudo-random number generator (sfc32). Every random decision in the game core goes
 * through an Rng so a run can be replayed exactly from its seed.
 */
export interface Rng {
  /** A float in [0, 1). */
  next(): number;
  /** An integer in [min, max], both inclusive. */
  int(min: number, max: number): number;
  /** A normally distributed float (Box-Muller). */
  gaussian(mean?: number, stdDev?: number): number;
}

/** Hashes a string seed into four 32-bit words (cyrb128). */
function hashSeed(seed: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

export function createRng(seed: string): Rng {
  return rngFrom(sfc32(seed));
}

/**
 * An `Rng` that counts the numbers it has drawn, so its position can be saved and the stream
 * picked up again exactly there. It gives the same numbers as `createRng(seed)`.
 *
 * `int` draws one number and `gaussian` two, so `draws` counts calls to `next` underneath.
 */
export interface RngStream extends Rng {
  /** The seed the stream was created from. */
  readonly seed: string;
  /** Numbers drawn since the start of the stream: its position. */
  readonly draws: number;
}

/**
 * The most draws `createRngStream` will skip to reach a saved position. A leg draws a few
 * thousand at most, so a position beyond this is a damaged save, not a long leg.
 */
export const MAX_STREAM_DRAWS = 10_000_000;

/**
 * Starts the stream of `seed` at position `draws`: the numbers `createRng(seed)` gives after its
 * first `draws`. Throws a `RangeError` for a position that isn't a whole number from 0 to
 * `MAX_STREAM_DRAWS`.
 */
export function createRngStream(seed: string, draws = 0): RngStream {
  if (!Number.isSafeInteger(draws) || draws < 0 || draws > MAX_STREAM_DRAWS) {
    throw new RangeError(
      `a stream position must be a whole number from 0 to ${MAX_STREAM_DRAWS}: ${draws}`,
    );
  }
  const raw = sfc32(seed);
  for (let i = 0; i < draws; i++) raw();
  let count = draws;
  const rng = rngFrom(() => {
    count++;
    return raw();
  });
  return {
    ...rng,
    seed,
    get draws() {
      return count;
    },
  };
}

/** The sfc32 generator seeded from `seed`: each call gives a float in [0, 1). */
function sfc32(seed: string): () => number {
  let [a, b, c, d] = hashSeed(seed);
  return (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

function rngFrom(next: () => number): Rng {
  return {
    next,
    int(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new RangeError(`invalid integer range [${min}, ${max}]`);
      }
      return min + Math.floor(next() * (max - min + 1));
    },
    gaussian(mean = 0, stdDev = 1) {
      // 1 - next() is in (0, 1], so the logarithm stays finite.
      const u = 1 - next();
      const v = next();
      return mean + stdDev * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
