/**
 * A strict stand-in for the bits of Web Audio the sound module uses. It keeps
 * no audio, but it throws where browsers throw (non-finite values, negative
 * times, zero exponential targets, double start) and tracks every node so
 * tests can check that one-shot graphs are stopped and disconnected.
 */

function finite(value: number, what: string): void {
  if (!Number.isFinite(value)) throw new TypeError(`${what} must be finite, got ${value}`);
}

function time(t: number, what: string): void {
  finite(t, what);
  if (t < 0) throw new RangeError(`${what} must not be negative, got ${t}`);
}

export interface ParamEvent {
  type: string;
  value: number;
  time: number;
  /** For a value curve: when it ends. */
  end?: number;
}

export class FakeParam {
  events: ParamEvent[] = [];
  private v: number;
  constructor(value: number) {
    this.v = value;
  }
  get value(): number {
    return this.v;
  }
  set value(x: number) {
    finite(x, "AudioParam.value");
    this.v = x;
  }
  setValueAtTime(value: number, t: number): this {
    finite(value, "setValueAtTime value");
    time(t, "setValueAtTime time");
    this.events.push({ type: "set", value, time: t });
    return this;
  }
  linearRampToValueAtTime(value: number, t: number): this {
    finite(value, "linearRamp value");
    time(t, "linearRamp time");
    this.events.push({ type: "linear", value, time: t });
    return this;
  }
  exponentialRampToValueAtTime(value: number, t: number): this {
    finite(value, "exponentialRamp value");
    time(t, "exponentialRamp time");
    if (value === 0) throw new RangeError("exponentialRamp target must not be zero");
    const prev = this.events[this.events.length - 1]?.value ?? this.v;
    if (prev === 0 || Math.sign(prev) !== Math.sign(value)) {
      throw new RangeError("exponentialRamp from zero or across zero");
    }
    this.events.push({ type: "exponential", value, time: t });
    return this;
  }
  setTargetAtTime(value: number, t: number, timeConstant: number): this {
    finite(value, "setTarget value");
    time(t, "setTarget time");
    finite(timeConstant, "setTarget timeConstant");
    if (timeConstant <= 0) throw new RangeError("setTarget timeConstant must be positive");
    this.events.push({ type: "target", value, time: t });
    return this;
  }
  setValueCurveAtTime(values: ArrayLike<number>, t: number, duration: number): this {
    time(t, "setValueCurve time");
    finite(duration, "setValueCurve duration");
    if (duration <= 0) throw new RangeError("setValueCurve duration must be positive");
    if (values.length < 2) throw new RangeError("setValueCurve needs at least two values");
    for (let i = 0; i < values.length; i++) finite(values[i] ?? Number.NaN, "setValueCurve value");
    const end = t + duration;
    // Browsers refuse a curve that overlaps any other automation event.
    for (const ev of this.events) {
      const clash = ev.end !== undefined ? t < ev.end && ev.time < end : ev.time > t && ev.time < end;
      if (clash) throw new Error("NotSupportedError: setValueCurve overlaps another event");
    }
    this.events.push({ type: "curve", value: values[values.length - 1] ?? 0, time: t, end });
    return this;
  }
  cancelScheduledValues(t: number): this {
    time(t, "cancelScheduledValues time");
    this.events = this.events.filter((e) => e.time < t);
    return this;
  }
}

export class FakeNode {
  readonly outputs = new Set<FakeNode | FakeParam>();
  readonly ctx: FakeAudioContext;
  readonly kind: string;
  constructor(ctx: FakeAudioContext, kind: string) {
    this.ctx = ctx;
    this.kind = kind;
    ctx.nodes.push(this);
  }
  connect<T extends FakeNode | FakeParam>(dest: T): T {
    if (!(dest instanceof FakeNode) && !(dest instanceof FakeParam)) throw new TypeError("connect to a non-node");
    if (dest instanceof FakeNode && dest.ctx !== this.ctx) throw new Error("connect across contexts");
    this.outputs.add(dest);
    return dest;
  }
  disconnect(): void {
    this.outputs.clear();
  }
}

export class FakeSource extends FakeNode {
  startTime: number | null = null;
  stopTime = Infinity;
  offset = 0;
  ended = false;
  onended: (() => void) | null = null;
  start(when = 0, offset = 0): void {
    if (this.startTime !== null) throw new Error("InvalidStateError: start() called twice");
    time(when, "start time");
    time(offset, "start offset");
    this.startTime = when;
    this.offset = offset;
    this.ctx.live.add(this);
  }
  stop(when = 0): void {
    if (this.startTime === null) throw new Error("InvalidStateError: stop() before start()");
    time(when, "stop time");
    if (!this.ended) this.stopTime = when;
  }
  /** When this source falls silent of its own accord. */
  naturalEnd(): number {
    return this.stopTime;
  }
}

export class FakeOscillator extends FakeSource {
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  type = "sine";
}

export class FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];
  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    if (numberOfChannels < 1 || length < 1) throw new RangeError("empty buffer");
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(ch: number): Float32Array {
    const data = this.channels[ch];
    if (!data) throw new RangeError(`no channel ${ch}`);
    return data;
  }
}

export class FakeBufferSource extends FakeSource {
  buffer: FakeBuffer | null = null;
  readonly playbackRate = new FakeParam(1);
  loop = false;
  override start(when = 0, offset = 0): void {
    if (this.buffer && offset > this.buffer.duration) throw new RangeError("offset past the end of the buffer");
    super.start(when, offset);
  }
  override naturalEnd(): number {
    const start = this.startTime ?? 0;
    const bufferEnd = this.buffer && !this.loop ? start + this.buffer.duration - this.offset : Infinity;
    return Math.min(this.stopTime, bufferEnd);
  }
}

const FILTER_TYPES = ["lowpass", "highpass", "bandpass", "lowshelf", "highshelf", "peaking", "notch", "allpass"];

export class FakeBiquad extends FakeNode {
  readonly frequency = new FakeParam(350);
  readonly Q = new FakeParam(1);
  readonly gain = new FakeParam(0);
  readonly detune = new FakeParam(0);
  private t = "lowpass";
  get type(): string {
    return this.t;
  }
  set type(value: string) {
    if (!FILTER_TYPES.includes(value)) throw new TypeError(`bad filter type ${value}`);
    this.t = value;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
}

export class FakePanner extends FakeNode {
  readonly pan = new FakeParam(0);
}

export class FakeConvolver extends FakeNode {
  buffer: FakeBuffer | null = null;
  normalize = true;
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
}

export class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  readonly nodes: FakeNode[] = [];
  /** Sources started and not yet ended. */
  readonly live = new Set<FakeSource>();
  readonly sampleRate = 48000;
  readonly destination: FakeNode;
  currentTime = 0;
  state: "suspended" | "running" | "closed" | "interrupted" = "suspended";
  resumeCalls = 0;

  constructor() {
    this.destination = new FakeNode(this, "destination");
    FakeAudioContext.instances.push(this);
  }
  resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = "running";
    return Promise.resolve();
  }
  createGain(): FakeGain {
    return new FakeGain(this, "gain");
  }
  createOscillator(): FakeOscillator {
    return new FakeOscillator(this, "oscillator");
  }
  createBufferSource(): FakeBufferSource {
    return new FakeBufferSource(this, "bufferSource");
  }
  createBiquadFilter(): FakeBiquad {
    return new FakeBiquad(this, "biquad");
  }
  createStereoPanner(): FakePanner {
    return new FakePanner(this, "panner");
  }
  createConvolver(): FakeConvolver {
    return new FakeConvolver(this, "convolver");
  }
  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor(this, "compressor");
  }
  createBuffer(channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(channels, length, sampleRate);
  }

  /** Moves the clock on and fires `ended` for every source that has finished. */
  advance(seconds: number): void {
    this.currentTime += seconds;
    for (const s of [...this.live]) {
      if (s.naturalEnd() <= this.currentTime) {
        s.ended = true;
        this.live.delete(s);
        s.onended?.();
      }
    }
  }

  sourcesOf<T extends FakeSource>(type: new (...args: never[]) => T): T[] {
    return this.nodes.filter((n): n is T => n instanceof type);
  }
}
