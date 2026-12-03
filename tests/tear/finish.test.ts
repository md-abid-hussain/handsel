import { describe, expect, it } from "vitest";
import { rng } from "../../shared/rng";
import { breakPaper } from "../../src/tear/finish";
import { FINISH } from "../../src/tear/tuning";

function area(p: number[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i += 2) {
    const j = (i + 2) % p.length;
    a += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!;
  }
  return Math.abs(a) / 2;
}

describe("breakPaper", () => {
  it("splits the sheet into a handful of pieces that share their torn edges and cover it", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const shards = breakPaper(600, 720, rng(seed));
      expect(shards.length).toBeGreaterThanOrEqual(FINISH.pieces[0]);
      expect(shards.length).toBeLessThanOrEqual(FINISH.pieces[1]);
      shards.forEach((s, i) => {
        // Each piece's second edge is exactly the next piece's first edge.
        expect(s.rays[1]).toEqual(shards[(i + 1) % shards.length]!.rays[0]);
        expect(s.delay + s.duration).toBeLessThanOrEqual(FINISH.duration);
      });
      const total = shards.reduce((sum, s) => sum + area(s.poly), 0);
      // The pieces tile the (slightly padded) sheet; ragged edges near the
      // burst point may overlap a little.
      expect(total).toBeGreaterThan(604 * 724 * 0.98);
      expect(total).toBeLessThan(604 * 724 * 1.05);
    }
  });
});
