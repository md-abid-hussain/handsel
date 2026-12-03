/** Small helpers for one-shot node graphs that clean up after themselves. */
import type { Engine } from "./engine";

/**
 * Disconnects every node in `nodes` once all `sources` have ended, then calls
 * `after`. Every short-lived sound goes through this, so nothing piles up.
 */
export function releaseWhenDone(
  sources: readonly AudioScheduledSourceNode[],
  nodes: readonly AudioNode[],
  after?: () => void,
): void {
  let left = sources.length;
  const finish = () => {
    left -= 1;
    if (left > 0) return;
    for (const n of nodes) {
      try {
        n.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    after?.();
  };
  for (const s of sources) s.onended = finish;
}

/** stop() that tolerates a node that has already been stopped (older Safari throws). */
export function safeStop(source: AudioScheduledSourceNode, when: number): void {
  try {
    source.stop(when);
  } catch {
    // Already stopped: nothing to do.
  }
}

/** A noise player started at a random point of the shared buffer. */
export function noiseSource(e: Engine, when: number, duration: number): AudioBufferSourceNode {
  const src = e.ctx.createBufferSource();
  src.buffer = e.noise;
  const room = Math.max(0, e.noise.duration - duration - 0.01);
  src.start(when, Math.random() * room);
  src.stop(when + duration);
  return src;
}

export function bandpass(e: Engine, frequency: number, q: number): BiquadFilterNode {
  const f = e.ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

/** A gain that rises to `peak` in `attack` seconds, then decays with time constant `decay`. */
export function strikeEnvelope(e: Engine, when: number, peak: number, attack: number, decay: number): GainNode {
  const g = e.ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + attack);
  g.gain.setTargetAtTime(0, when + attack, decay);
  return g;
}

export function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}

/** Uniform between lo and hi. */
export function between(lo: number, hi: number): number {
  return lo + Math.random() * (hi - lo);
}

/** Log-uniform between lo and hi: even spread across octaves. */
export function logBetween(lo: number, hi: number): number {
  return lo * Math.pow(hi / lo, Math.random());
}
