import { describe, expect, it } from "vitest";
import { REVERB_SECONDS, fillImpulse } from "../../src/audio/reverb";

function energy(data: Float32Array, from: number, to: number): number {
  let sum = 0;
  for (let i = from; i < to; i++) sum += (data[i] ?? 0) ** 2;
  return sum;
}

describe("fillImpulse", () => {
  const rate = 48000;
  const length = Math.floor(REVERB_SECONDS * rate);
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  fillImpulse(left, right, rate);

  it("is finite, silent during the pre-delay and silent at the very end", () => {
    for (const data of [left, right]) {
      expect(data.every(Number.isFinite)).toBe(true);
      // Math.abs: the faded-out tail ends in -0 when its last noise value is negative.
      expect(Math.abs(data[0] ?? 1)).toBe(0);
      expect(Math.abs(data[length - 1] ?? 1)).toBe(0);
    }
  });

  it("decays: a short, light room", () => {
    const tenth = Math.floor(rate / 10);
    const early = energy(left, 0, tenth);
    const late = energy(left, length - tenth, length);
    expect(late).toBeLessThan(early / 1000);
  });

  it("is wide: the two channels differ", () => {
    let same = 0;
    for (let i = 0; i < length; i++) if (left[i] === right[i]) same += 1;
    expect(same / length).toBeLessThan(0.05);
  });
});
