import { describe, expect, it } from "vitest";
import { drawPaper, PAPERS } from "../../src/tear";
import { layoutPattern } from "../../src/tear/pattern-layout";
import { MockCanvas, MockDocument } from "./mock-canvas";

describe("PAPERS", () => {
  it("has the five house papers with their palettes", () => {
    expect(PAPERS.map((p) => [p.id, p.name, p.pattern, p.base])).toEqual([
      ["confetti", "Confetti", "confetti", "#F5EBDD"],
      ["stripes", "Candy stripes", "stripes", "#C5283D"],
      ["stars", "Night stars", "stars", "#1C2A4A"],
      ["dots", "Spots", "dots", "#EFA72B"],
      ["boughs", "Boughs", "boughs", "#1F5A4E"],
    ]);
    expect(PAPERS.find((p) => p.id === "confetti")!.inks).toEqual(["#C5283D", "#EFA72B", "#1C2A4A", "#F3A9B6"]);
    expect(PAPERS.find((p) => p.id === "stripes")!.inks).toEqual(["#F5EBDD", "#F3A9B6"]);
    expect(PAPERS.find((p) => p.id === "stars")!.inks).toEqual(["#EFA72B", "#F5EBDD", "#F3A9B6"]);
    expect(PAPERS.find((p) => p.id === "dots")!.inks).toEqual(["#C5283D", "#F5EBDD", "#1C2A4A"]);
    expect(PAPERS.find((p) => p.id === "boughs")!.inks).toEqual(["#F5EBDD", "#C5283D", "#EFA72B"]);
  });

  it("has unique ids and seeds", () => {
    expect(new Set(PAPERS.map((p) => p.id)).size).toBe(PAPERS.length);
    expect(new Set(PAPERS.map((p) => p.seed)).size).toBe(PAPERS.length);
  });
});

describe("pattern layout", () => {
  for (const paper of PAPERS) {
    it(`${paper.id}: is deterministic, fills the paper and uses only its inks`, () => {
      const a = layoutPattern(paper.pattern, paper.seed, paper.inks.length, 1.2);
      expect(layoutPattern(paper.pattern, paper.seed, paper.inks.length, 1.2)).toEqual(a);
      expect(a.prims.length).toBeGreaterThan(20);
      expect(a.prims.length).toBeLessThan(2500);
      expect(a.shifts).toHaveLength(paper.inks.length);
      const used = new Set(a.prims.map((p) => p.ink));
      expect(used.size).toBe(paper.inks.length);
      for (const ink of used) expect(ink).toBeLessThan(paper.inks.length);
      // Motifs reach every quarter of the sheet.
      const quarters = new Set<string>();
      for (const p of a.prims) {
        const xs = p.kind === "disc" ? [p.x - p.r, p.x + p.r] : p.pts.filter((_, i) => i % 2 === 0);
        const ys = p.kind === "disc" ? [p.y - p.r, p.y + p.r] : p.pts.filter((_, i) => i % 2 === 1);
        for (const [qx, qy] of [
          [0, 0],
          [0.5, 0],
          [0, 0.6],
          [0.5, 0.6],
        ] as const) {
          if (Math.max(...xs) > qx && Math.min(...xs) < qx + 0.5 && Math.max(...ys) > qy && Math.min(...ys) < qy + 0.6) {
            quarters.add(`${qx},${qy}`);
          }
        }
      }
      expect(quarters.size).toBe(4);
    });
  }

  it("winds every polygon the same way, so overlaps on one plate stay filled", () => {
    for (const paper of PAPERS) {
      for (const p of layoutPattern(paper.pattern, paper.seed, paper.inks.length, 1.2).prims) {
        if (p.kind !== "poly") continue;
        let area = 0;
        for (let i = 0; i < p.pts.length; i += 2) {
          const j = (i + 2) % p.pts.length;
          area += p.pts[i]! * p.pts[j + 1]! - p.pts[j]! * p.pts[i + 1]!;
        }
        expect(area).toBeGreaterThan(0);
      }
    }
  });
});

describe("drawPaper", () => {
  it("prints the same way every time, at thumbnail size, in a bounded number of calls", () => {
    for (const paper of PAPERS) {
      const doc = new MockDocument();
      const one = new MockCanvas(doc);
      const two = new MockCanvas(doc);
      drawPaper(one.getContext(), 120, 144, paper);
      drawPaper(two.getContext(), 120, 144, paper);
      expect(two.ops).toEqual(one.ops);
      expect(one.ops.length).toBeLessThan(20000);
      expect(one.ops.some((op) => op[0] === "fill")).toBe(true);
    }
  });

  it("scales motifs with the width, so a bigger sheet is the same picture", () => {
    const paper = PAPERS[0]!;
    const doc = new MockDocument();
    const small = new MockCanvas(doc);
    const big = new MockCanvas(doc);
    drawPaper(small.getContext(), 100, 120, paper);
    drawPaper(big.getContext(), 300, 360, paper);
    const arcs = (c: MockCanvas) => c.ops.filter((op) => op[0] === "arc");
    const a = arcs(small);
    const b = arcs(big);
    expect(b.length).toBe(a.length);
    a.forEach((op, i) => {
      expect(b[i]![1] as number).toBeCloseTo((op[1] as number) * 3, 6);
      expect(b[i]![3] as number).toBeCloseTo((op[3] as number) * 3, 6);
    });
  });

  it("does nothing for an empty sheet", () => {
    const c = new MockCanvas(new MockDocument());
    drawPaper(c.getContext(), 0, 100, PAPERS[1]!);
    expect(c.ops).toEqual([]);
  });
});
