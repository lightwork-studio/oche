/** How loud a sound is to an ear, for the tests: the K-weighting of ITU-R BS.1770. */

type Curve = Float32Array | Float64Array;

/** Two poles and two zeros, run over a whole channel. */
function biquad(x: Curve, b: readonly number[], a: readonly number[]): Float64Array {
  const [b0 = 0, b1 = 0, b2 = 0] = b;
  const [a1 = 0, a2 = 0] = a;
  const out = new Float64Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = x[i] ?? 0;
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    [x2, x1, y2, y1] = [x1, v, y1, y];
    out[i] = y;
  }
  return out;
}

/** Lifts what a head does (the highs) and drops what an ear hardly hears (the lowest lows). */
function kWeighted(channel: Float32Array, rate: number): Float64Array {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const top = 10 ** (3.999843853973347 / 20);
  const mid = top ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf = biquad(
    channel,
    [
      (top + (mid * k) / q + k * k) / a0,
      (2 * (k * k - top)) / a0,
      (top - (mid * k) / q + k * k) / a0,
    ],
    [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0],
  );
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  return biquad(shelf, [1, -2, 1], [(2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]);
}

/**
 * The loudest `seconds` of a sound in LUFS, a mono one on both speakers, or all of it when it is
 * shorter.
 */
export function loudestLufs(
  channels: readonly Float32Array[],
  rate: number,
  seconds: number,
): number {
  const heard = channels.map((c) => kWeighted(c, rate));
  const both = heard.length === 1 ? [...heard, ...heard] : heard;
  const length = both[0]?.length ?? 0;
  const size = Math.max(1, Math.min(length, Math.round(seconds * rate)));
  let sum = 0;
  let most = 0;
  for (let i = 0; i < length; i++) {
    for (const c of both) sum += (c[i] ?? 0) ** 2 - (i >= size ? (c[i - size] ?? 0) ** 2 : 0);
    if (i >= size - 1) most = Math.max(most, sum / size);
  }
  return -0.691 + 10 * Math.log10(Math.max(most, 1e-20));
}

/** A channel with everything outside a band taken out, 24 dB an octave to either side. */
export function bandOf(channel: Float32Array, rate: number, from: number, to: number): Curve {
  let out: Curve = channel;
  for (const [hz, high] of [
    [from, true],
    [from, true],
    [to, false],
    [to, false],
  ] as const) {
    const w = (2 * Math.PI * hz) / rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / Math.SQRT2;
    const a0 = 1 + alpha;
    const edge = (high ? 1 + cos : 1 - cos) / (2 * a0);
    out = biquad(
      out,
      [edge, high ? -2 * edge : 2 * edge, edge],
      [(-2 * cos) / a0, (1 - alpha) / a0],
    );
  }
  return out;
}

/** The power of a channel: the mean of its squares, between two samples. */
export function powerOf(channel: Curve, from = 0, to = channel.length): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += (channel[i] ?? 0) ** 2;
  return sum / Math.max(1, to - from);
}
