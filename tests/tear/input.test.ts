import { describe, expect, it } from "vitest";
import { attachTearInput, reserveStrokeIds } from "../../src/tear";
import { PointSampler } from "../../src/tear/sampler";

type Listener = (e: unknown) => void;

/** Just enough of an HTMLElement for pointer input. */
class FakeElement {
  readonly style = { touchAction: "pan-y" };
  readonly listeners = new Map<string, Set<Listener>>();
  readonly captured = new Set<number>();

  addEventListener(type: string, fn: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(fn);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }
  getBoundingClientRect() {
    return { left: 10, top: 20, width: 200, height: 240 };
  }
  setPointerCapture(id: number): void {
    this.captured.add(id);
  }
  releasePointerCapture(id: number): void {
    this.captured.delete(id);
  }
  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }
  fire(type: string, init: Record<string, unknown>): void {
    const e = { pointerId: 1, isPrimary: true, pointerType: "touch", button: 0, preventDefault() {}, ...init };
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
  get listenerCount(): number {
    let n = 0;
    for (const s of this.listeners.values()) n += s.size;
    return n;
  }
}

function record() {
  const log: string[] = [];
  const points = new Map<number, number[]>();
  return {
    log,
    points,
    handlers: {
      onStart: (id: number) => log.push(`start ${id}`),
      onPoints: (id: number, pts: number[]) => {
        log.push(`points ${id} ${pts.length / 2}`);
        points.set(id, [...(points.get(id) ?? []), ...pts]);
      },
      onEnd: (id: number) => log.push(`end ${id}`),
    },
  };
}

describe("PointSampler", () => {
  it("only accepts points a minimum distance (in widths) from the last one", () => {
    const s = new PointSampler(0.01);
    s.start(0.5, 0.5, 1.2);
    expect(s.accept(0.505, 0.5)).toBe(false);
    expect(s.accept(0.511, 0.5)).toBe(true);
    // Vertical distance counts in widths too: 0.009 heights = 0.0108 widths.
    expect(s.accept(0.511, 0.509)).toBe(true);
    expect(s.accept(0.511, 0.5165)).toBe(false);
  });
});

describe("attachTearInput", () => {
  it("turns a drag into one stroke of normalised, clamped, thinned points", () => {
    const el = new FakeElement();
    const r = record();
    const detach = attachTearInput(el as unknown as HTMLElement, r.handlers);
    expect(el.style.touchAction).toBe("none");

    el.fire("pointerdown", { clientX: 110, clientY: 140 });
    const id = Number(r.log[0]!.split(" ")[1]);
    expect(el.captured.has(1)).toBe(true);
    // Tiny moves are dropped; real moves come through, coalesced events included.
    el.fire("pointermove", { clientX: 110.5, clientY: 140 });
    el.fire("pointermove", {
      clientX: 130,
      clientY: 140,
      getCoalescedEvents: () => [
        { clientX: 115, clientY: 140 },
        { clientX: 120, clientY: 140 },
        { clientX: 130, clientY: 140 },
      ],
    });
    // Off the element: clamped to the edge.
    el.fire("pointermove", { clientX: 500, clientY: -50 });
    el.fire("pointerup", {});

    expect(r.log).toEqual([`start ${id}`, `points ${id} 1`, `points ${id} 3`, `points ${id} 1`, `end ${id}`]);
    const pts = r.points.get(id)!;
    expect(pts.slice(0, 2)).toEqual([0.5, 0.5]);
    expect(pts[2]).toBeCloseTo(0.525, 10);
    expect(pts.slice(-2)).toEqual([1, 0]);
    expect(el.captured.size).toBe(0);

    detach();
    expect(el.style.touchAction).toBe("pan-y");
    expect(el.listenerCount).toBe(0);
  });

  it("tracks one pointer at a time and numbers strokes upwards", () => {
    const el = new FakeElement();
    const r = record();
    const detach = attachTearInput(el as unknown as HTMLElement, r.handlers);
    el.fire("pointerdown", { pointerId: 1, clientX: 20, clientY: 30 });
    el.fire("pointerdown", { pointerId: 2, isPrimary: false, clientX: 60, clientY: 60 });
    el.fire("pointermove", { pointerId: 2, clientX: 90, clientY: 90 });
    el.fire("pointercancel", { pointerId: 1 });
    el.fire("pointerdown", { pointerId: 3, clientX: 40, clientY: 40 });
    el.fire("pointerleave", { pointerId: 3 });
    const starts = r.log.filter((l) => l.startsWith("start")).map((l) => Number(l.split(" ")[1]));
    expect(starts).toHaveLength(2);
    expect(starts[1]).toBe(starts[0]! + 1);
    expect(r.log.filter((l) => l.startsWith("end"))).toHaveLength(2);
    detach();
  });

  it("keeps ids unique across re-attaching, and can skip past ids already used", () => {
    const el = new FakeElement();
    const a = record();
    attachTearInput(el as unknown as HTMLElement, a.handlers)();
    const detach = attachTearInput(el as unknown as HTMLElement, a.handlers);
    el.fire("pointerdown", { clientX: 20, clientY: 30 });
    el.fire("pointerup", {});
    reserveStrokeIds(1000);
    el.fire("pointerdown", { clientX: 20, clientY: 30 });
    el.fire("pointerup", {});
    const starts = a.log.filter((l) => l.startsWith("start")).map((l) => Number(l.split(" ")[1]));
    expect(starts[0]).toBeGreaterThanOrEqual(1);
    expect(starts[1]).toBe(1001);
    detach();
  });

  it("ignores the right mouse button and ends an open stroke on detach", () => {
    const el = new FakeElement();
    const r = record();
    const detach = attachTearInput(el as unknown as HTMLElement, r.handlers);
    el.fire("pointerdown", { pointerType: "mouse", button: 2, clientX: 20, clientY: 30 });
    expect(r.log).toEqual([]);
    el.fire("pointerdown", { pointerType: "mouse", button: 0, clientX: 20, clientY: 30 });
    detach();
    expect(r.log.at(-1)).toMatch(/^end /);
  });
});
