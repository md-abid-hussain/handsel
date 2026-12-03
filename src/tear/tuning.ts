/**
 * Every knob for the look and feel of the paper, in one place.
 * Distances are in paper widths (1 = the full width of the paper) unless noted.
 */

/** Warm-white core of the paper: torn rims, scrap backs, fibres. */
export const CORE = "#FBF7F0";

/** Direction towards the lamp in screen space (y down): above, slightly left. */
export const LIGHT = { x: -0.287, y: -0.958 } as const;

export const TEAR = {
  /**
   * Height / width of the paper the tear geometry assumes (the parcel is 5:6).
   * Geometry is built in this isotropic space and stored normalised, so it
   * never depends on the real canvas size.
   */
  aspect: 1.2,

  /** Mean half-width of the torn strip (strip is ~17% of the paper wide: a rip, not a scratch). */
  halfWidth: 0.085,
  /** Slow ± variation of the width along the stroke, and its wavelength. */
  widthWobble: 0.26,
  widthWavelength: 0.12,
  /** Extra width (fraction) when consecutive points are far apart (a fast rip). */
  speedWiden: 0.2,
  /** Point spacing that counts as slow and as fast. */
  speedSpacing: [0.008, 0.035] as const,
  /** How quickly the width follows the spacing (0..1 per point). */
  speedFollow: 0.3,
  /** A stroke starts as a puncture this fraction as wide, widening over `startRamp`. */
  startFactor: 0.42,
  startRamp: 0.05,
  /** The tear runs ahead of the finger as a tapering crack: length × half-width. */
  tipLength: 1.0,
  tipPower: 0.85,
  /** Sideways wander of the crack tip, × half-width. */
  tipBend: 0.35,

  /** Sample spacing along the edge; every jag wavelength is a multiple of it. */
  step: 0.0025,
  /**
   * Torn-edge roughness octaves: [wavelength in steps, amplitude]. Each side
   * has its own noise, so the coarse octave makes the two edges wander apart.
   */
  jag: [
    [24, 0.008],
    [9, 0.0056],
    [3, 0.0026],
    [1, 0.0012],
  ] as const,
  /** The ragged edge never comes closer to the centre line than this × half-width. */
  minEdge: 0.35,
  /** Radial cracks around a puncture, and their length × the puncture radius. */
  punctureCracks: [3, 5] as const,
  crackLength: [0.5, 1.0] as const,

  /** Warm-white rim where the printed layer has peeled from the core: patchy, mostly thin. */
  rimMin: 0.0008,
  rimMax: 0.017,
  rimWavelength: 0.055,

  /** Loose fibres hanging into the hole. */
  fibreSpacing: 0.003,
  fibreDensity: 0.5,
  fibreLength: [0.0012, 0.0062] as const,
  /**
   * Fibres may hang into paper this stroke tore within this arc length (its
   * own crack tip running ahead), but not into older holes.
   */
  fibreRecent: 0.09,
  /** Short hairs on the outer edge of the rim, feathering into the print. */
  tuftSpacing: 0.0038,
  tuftDensity: 0.45,
  tuftLength: [0.0007, 0.0028] as const,

  /** Consecutive points further apart than this start a fresh puncture. */
  splitJump: 0.2,
  /** Points closer than this to the previous one are dropped. */
  minStep: 0.0001,
} as const;

/** Stroke widths for the torn-edge details, as a fraction of canvas width, with pixel floors. */
export const LINES = {
  edge: 0.0013,
  edgeMinPx: 1.0,
  /** Alpha of the thin cut-edge line on the lit side and extra on the shaded side. */
  edgeAlpha: 0.1,
  edgeShadeAlpha: 0.45,
  edgeColor: "#4A3828",
  fibre: 0.001,
  fibreMinPx: 0.9,
  tuft: 0.0009,
  tuftMinPx: 0.8,
  /** Alpha of the outer, half-peeled part of the rim. */
  featherAlpha: 0.6,
} as const;

export const SURFACE = {
  maxDpr: 2,
  /**
   * Longest side of any backing store, in device pixels. The 3D parcel
   * uploads the whole paper to the GPU each time it tears, so this is also
   * its upload size: 1100 is still more than the top ever shows on screen.
   */
  maxSide: 1100,
} as const;

export const SCRAPS = {
  /** Most scraps in the air at once (also the sprite pool size). */
  max: 18,
  /** Torn length between scraps, random in this range. */
  gap: [0.02, 0.05] as const,
  /** Scrap radius. */
  size: [0.013, 0.028] as const,
  /** Seconds a scrap lives. */
  life: [1.0, 1.6] as const,
  /** Paper widths per second squared, and air drag per second. */
  gravity: 2.4,
  drag: 3.4,
} as const;

export const FINISH = {
  /** Seconds for the remaining paper to fall away. */
  duration: 0.9,
  /** Seconds for the reduced-motion fade. */
  fade: 0.35,
  pieces: [5, 7] as const,
  /** How far each piece folds over its outer edge, radians. */
  fold: 1.45,
  /** Scraps thrown when the paper bursts. */
  scraps: 10,
} as const;

export const INPUT = {
  /** Minimum pointer travel between samples, in paper widths. */
  minDistance: 0.006,
} as const;

/** Side of the coarse coverage grid used for progress. */
export const GRID = 48;
/** Side of the finer grid that keeps loose fibres out of older holes. */
export const FIBRE_GRID = 160;
