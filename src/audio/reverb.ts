/**
 * A small wooden room, generated rather than recorded: a few early
 * reflections, then a noise tail whose highs die faster than its lows.
 */

/** Length of the impulse response in seconds. */
export const REVERB_SECONDS = 1.1;
/** Time for the tail to fall 60 dB. */
const RT60 = 0.9;
const PREDELAY = 0.007;
/** [ms after the pre-delay, gain]: walls and table close by. */
const EARLY: ReadonlyArray<readonly [number, number]> = [
  [2.9, 0.32],
  [6.7, 0.26],
  [10.3, 0.22],
  [15.8, 0.17],
  [22.4, 0.13],
  [29.9, 0.09],
];

/** Fills a stereo impulse response in place. */
export function fillImpulse(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number,
  random: () => number = Math.random,
): void {
  const tau = RT60 / 6.91;
  const pre = Math.floor(PREDELAY * sampleRate);
  const fadeOut = Math.floor(0.04 * sampleRate);
  [left, right].forEach((data, ch) => {
    const n = data.length;
    let lp = 0;
    for (let i = 0; i < n; i++) {
      if (i < pre) {
        data[i] = 0;
        continue;
      }
      const t = (i - pre) / sampleRate;
      const swell = Math.min(1, t / 0.012);
      // One-pole low-pass that closes over time: air and wood soak up the highs.
      const k = 0.1 + 0.5 * Math.exp(-t / 0.2);
      lp += k * (random() * 2 - 1 - lp);
      const toEnd = n - 1 - i;
      const tail = toEnd < fadeOut ? toEnd / fadeOut : 1;
      data[i] = lp * Math.exp(-t / tau) * swell * tail;
    }
    for (const [ms, gain] of EARLY) {
      // Offset the right channel a little so the room is wide, not centred.
      const at = pre + Math.round(((ms + ch * 1.7) / 1000) * sampleRate);
      if (at < n) data[at] = (data[at] ?? 0) + (ch === 0 ? gain : -gain);
    }
  });
}

export function buildImpulse(ctx: BaseAudioContext): AudioBuffer {
  const length = Math.floor(REVERB_SECONDS * ctx.sampleRate);
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  fillImpulse(buffer.getChannelData(0), buffer.getChannelData(1), ctx.sampleRate);
  return buffer;
}
