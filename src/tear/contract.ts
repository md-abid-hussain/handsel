/**
 * Contract for the paper-tear engine. The views are written against these
 * types; `src/tear/index.ts` must export implementations with these names:
 *
 *   createTearEngine(options: TearEngineOptions): TearEngine
 *   attachTearInput(el: HTMLElement, handlers: TearInputHandlers): () => void
 *   drawPaper(ctx: CanvasRenderingContext2D, w: number, h: number, style: PaperStyle): void
 *   PAPERS: readonly PaperStyle[]
 *
 * All coordinates are normalised to the paper area: x, y in [0, 1].
 * The same stroke input must produce the same picture on every device and
 * at every canvas size, because watchers re-render the opener's strokes.
 */

export type PatternKind = "confetti" | "stripes" | "stars" | "dots" | "boughs";

export interface PaperStyle {
  /** Stable id, safe to send over the wire and store. */
  id: string;
  /** Human name shown in the paper picker. */
  name: string;
  seed: number;
  pattern: PatternKind;
  /** Paper ground colour. */
  base: string;
  /** Two to four flat ink colours printed on the ground. */
  inks: string[];
}

export interface TearInfo {
  /** Length of the newly torn segment, in normalised units. */
  distance: number;
  /** Where the tear currently is. */
  x: number;
  y: number;
  /** Normalised units per second; 0 when it cannot be known (remote replay). */
  speed: number;
}

export interface TearEngineOptions {
  /** Paper layer. Sized by CSS; the engine owns its backing store and DPR. */
  canvas: HTMLCanvasElement;
  /** Optional overlay, same box as `canvas`, for falling scraps of paper. */
  scrapsCanvas?: HTMLCanvasElement;
  style: PaperStyle;
  /** Fired when the torn fraction of the paper changes (0 to 1). */
  onProgress?: (fraction: number) => void;
  /** Fired for every appended segment; drives sound and the music box. */
  onTear?: (info: TearInfo) => void;
}

export interface TearEngine {
  /** Call when the canvas's CSS size changes. Redraws from the stroke log. */
  resize(): void;
  /**
   * Appends points to a stroke: flat [x0, y0, x1, y1, ...], normalised.
   * A new strokeId starts a new stroke. Used for local and remote input alike.
   * `silent` skips onTear and scraps (used when catching up on old strokes).
   */
  addPoints(strokeId: number, pts: readonly number[], silent?: boolean): void;
  endStroke(strokeId: number): void;
  /** Fraction of the paper torn away, 0 to 1. */
  readonly progress: number;
  /** Lets the remaining paper fall away. Resolves when the animation ends. */
  finish(): Promise<void>;
  /** Fresh, untorn paper; optionally in a new style. */
  reset(style?: PaperStyle): void;
  destroy(): void;
}

export interface TearInputHandlers {
  onStart(strokeId: number): void;
  /** Newly sampled points for this stroke: flat, normalised, clamped to [0, 1]. */
  onPoints(strokeId: number, pts: number[]): void;
  onEnd(strokeId: number): void;
}
