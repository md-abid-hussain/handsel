/**
 * Recording stand-ins for canvas, document and window, so the engine can run
 * under Node. Every context call and property write is logged as an op;
 * canvases in arguments are logged as "canvas" so logs from different
 * engines compare equal.
 */
export type Op = [string, ...unknown[]];

const STATE_DEFAULTS: Record<string, unknown> = {
  globalAlpha: 1,
  globalCompositeOperation: "source-over",
  fillStyle: "#000",
  strokeStyle: "#000",
  lineWidth: 1,
  lineCap: "butt",
  lineJoin: "miter",
  shadowBlur: 0,
  shadowColor: "transparent",
  shadowOffsetX: 0,
  shadowOffsetY: 0,
};

function simplify(v: unknown): unknown {
  if (v instanceof MockCanvas) return "canvas";
  if (v && typeof v === "object") return "object";
  return v;
}

export class MockCanvas {
  readonly ownerDocument: MockDocument;
  readonly ops: Op[] = [];
  readonly style: Record<string, string> = {};
  clientWidth: number;
  clientHeight: number;
  private w = 300;
  private h = 150;
  private readonly ctx: CanvasRenderingContext2D;

  constructor(doc: MockDocument, cssW = 0, cssH = 0) {
    this.ownerDocument = doc;
    this.clientWidth = cssW;
    this.clientHeight = cssH;
    this.ctx = makeContext(this);
  }

  get width(): number {
    return this.w;
  }
  set width(v: number) {
    this.w = v;
    this.ops.push(["reset:width", v]);
  }
  get height(): number {
    return this.h;
  }
  set height(v: number) {
    this.h = v;
    this.ops.push(["reset:height", v]);
  }

  getContext(): CanvasRenderingContext2D {
    return this.ctx;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.clientWidth, height: this.clientHeight };
  }

  /** Ops since `from`, for comparing two engines. */
  since(from: number): Op[] {
    return this.ops.slice(from);
  }
}

function makeContext(canvas: MockCanvas): CanvasRenderingContext2D {
  const state: Record<string, unknown> = { ...STATE_DEFAULTS };
  const ops = canvas.ops;
  const methods: Record<string, (...args: unknown[]) => unknown> = {
    createRadialGradient: (...a) => {
      ops.push(["createRadialGradient", ...a]);
      return { addColorStop: (...b: unknown[]) => ops.push(["addColorStop", ...b]) };
    },
    createLinearGradient: (...a) => {
      ops.push(["createLinearGradient", ...a]);
      return { addColorStop: (...b: unknown[]) => ops.push(["addColorStop", ...b]) };
    },
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray((w as number) * (h as number) * 4) }),
  };
  const proxy = new Proxy(
    {},
    {
      get(_t, key) {
        if (key === "canvas") return canvas;
        if (typeof key !== "string") return undefined;
        const m = methods[key];
        if (m) return m;
        if (key in state) return state[key];
        return (...args: unknown[]) => {
          ops.push([key, ...args.map(simplify)]);
        };
      },
      set(_t, key, value) {
        if (typeof key !== "string") return false;
        state[key] = value;
        ops.push(["set:" + key, simplify(value)]);
        return true;
      },
    },
  );
  return proxy as unknown as CanvasRenderingContext2D;
}

export class MockWindow {
  devicePixelRatio = 1;
  reducedMotion = false;
  private readonly frames = new Map<number, (t: number) => void>();
  private nextId = 1;

  requestAnimationFrame(cb: (t: number) => void): number {
    const id = this.nextId++;
    this.frames.set(id, cb);
    return id;
  }

  cancelAnimationFrame(id: number): void {
    this.frames.delete(id);
  }

  matchMedia(query: string): { matches: boolean; media: string } {
    const self = this;
    return {
      media: query,
      get matches() {
        return query.includes("reduce") && self.reducedMotion;
      },
    };
  }

  get pendingFrames(): number {
    return this.frames.size;
  }

  /** Runs every queued frame callback once, at time t. */
  runFrames(t: number): void {
    const due = [...this.frames.values()];
    this.frames.clear();
    for (const cb of due) cb(t);
  }
}

export class MockDocument {
  readonly defaultView: MockWindow;
  readonly created: MockCanvas[] = [];

  constructor(view: MockWindow = new MockWindow()) {
    this.defaultView = view;
  }

  createElement(tag: string): MockCanvas {
    if (tag !== "canvas") throw new Error(`unexpected element ${tag}`);
    const c = new MockCanvas(this);
    this.created.push(c);
    return c;
  }
}

/** A visible canvas of the given CSS size, in a fresh document and window. */
export function mockStage(cssW = 200, cssH = 240): { doc: MockDocument; win: MockWindow; canvas: MockCanvas; scraps: MockCanvas } {
  const win = new MockWindow();
  const doc = new MockDocument(win);
  const canvas = new MockCanvas(doc, cssW, cssH);
  const scraps = new MockCanvas(doc, cssW, cssH);
  return { doc, win, canvas, scraps };
}

export function asCanvas(c: MockCanvas): HTMLCanvasElement {
  return c as unknown as HTMLCanvasElement;
}
