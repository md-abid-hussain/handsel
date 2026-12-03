/**
 * The parcel's state as numbers, so any moment between wrapped and open can
 * be shown, forwards or backwards: by a scroll position, by the packing
 * moment (the opening run backwards), or by the one-way animations, which
 * are tweens of these same numbers.
 *
 * Everything here is pure: progress in, placements out. The scene applies
 * them to its meshes.
 */

/** Each value runs 0 (as packed) to 1 (as opened). */
export interface Pose {
  /** Bow shrinks, ribbon whisked off, tag slides to the felt. */
  ribbon: number;
  /** The top lifts away and the sides fall open. */
  paper: number;
  /** The lid lifts and goes, the tissue folds back, light comes out. */
  lid: number;
  /** The things inside rise, fan out and turn to face the viewer. */
  items: number;
  /** The risen things come forward and fade, giving way to the page. */
  handoff: number;
}

export const WRAPPED: Pose = { ribbon: 0, paper: 0, lid: 0, items: 0, handoff: 0 };
export const OPENED: Pose = { ribbon: 1, paper: 1, lid: 1, items: 1, handoff: 0 };

/** A viewpoint: degrees above the table, how much of the scene to fit, and what to look at. */
export interface CameraPose {
  elevation: number;
  radius: number;
  target: [number, number, number];
}

export type View = "hero" | "tear" | "open" | "table";

export const VIEWS: Record<View, CameraPose> = {
  // A three-quarter beauty angle while it is still wrapped.
  hero: { elevation: 47, radius: 0.92, target: [0, 0.2, 0.02] },
  // Higher and closer, so the top is easy to reach with a finger.
  tear: { elevation: 62, radius: 0.84, target: [0, 0.16, 0.05] },
  // Looking down into the open box.
  open: { elevation: 64, radius: 1.1, target: [0, 0.32, -0.06] },
  // Everything out on the table: the open box further off, high in the picture.
  table: { elevation: 66, radius: 1.5, target: [0, 0.25, 0.3] },
};

/* ---------- Timings of the one-way animations, in seconds ---------- */

/** Untie: bow 0.26 s, ribbon away 0.42 s after 0.14 s, tag 0.6 s after 0.1 s. */
export const UNTIE_SECONDS = 0.7;
/** Paper: top lifts 0.55 s; each of four sides falls for 0.62 s, 0.07 s apart after 0.08 s. */
export const PAPER_SECONDS = 0.91;
/** Lid: lifts 0.34 s; then it goes (0.6 s), tissue folds, and the glow comes up over 1.05 s. */
export const LID_SECONDS = 1.39;
/** When the first thing starts to rise, counted from the start of the lid. */
export const ITEMS_DELAY = 0.84;
export const itemsSeconds = (count: number) => 0.95 + 0.13 * Math.max(0, count - 1);
export const handoffSeconds = (count: number) => 0.5 + 0.07 * Math.max(0, count - 1);
/** The pause between rising and being handed forward. */
export const HANDOFF_PAUSE = 0.25;

/* ---------- Easing ---------- */

export const clamp01 = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
export const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeIn = (t: number) => t * t * t;
export const easeOutBack = (t: number) => {
  const c = 1.4;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};
export const smooth = (t: number) => t * t * (3 - 2 * t);

/** Where `seconds` falls inside a stretch that starts at `start` and lasts `length`, as 0–1. */
export function within(seconds: number, start: number, length: number): number {
  return length <= 0 ? (seconds >= start ? 1 : 0) : clamp01((seconds - start) / length);
}

/* ---------- Placements ---------- */

export interface RibbonPlacement {
  /** Multipliers on the bow's size. */
  bowScale: [number, number, number];
  /** Extra height of the bow as it is tugged. */
  bowLift: number;
  /** How much of each ribbon strip is left, 1 to 0. */
  strips: number;
  /** The tag's offset from home and its spin about the vertical. */
  tag: [number, number, number];
  tagSpin: number;
  visible: boolean;
}

/** `boxHeight` is how far the tag falls to reach the felt. */
export function ribbonAt(progress: number, boxHeight: number): RibbonPlacement {
  const s = clamp01(progress) * UNTIE_SECONDS;
  const bow = easeIn(within(s, 0, 0.26));
  const strips = easeIn(within(s, 0.14, 0.42));
  const tag = easeOut(within(s, 0.1, 0.6));
  return {
    bowScale: [1 - 0.86 * bow, 1 - 0.92 * bow, 1 - 0.6 * bow],
    bowLift: 0.05 * Math.sin(bow * Math.PI),
    strips: 1 - strips,
    tag: [0.62 * tag, -(boxHeight + 0.014) * easeIn(tag), -0.2 * tag],
    tagSpin: 0.42 * tag,
    visible: progress < 1,
  };
}

export interface PaperPlacement {
  topLift: number;
  topBack: number;
  topTilt: number;
  topOpacity: number;
  topVisible: boolean;
  /** How far each side has fallen open, in radians, front, back, right, left. */
  sides: [number, number, number, number];
}

export function paperAt(progress: number): PaperPlacement {
  const s = clamp01(progress) * PAPER_SECONDS;
  const top = easeIn(within(s, 0, 0.55));
  const side = (i: number) => (Math.PI / 2) * easeOutBack(within(s, 0.08 + i * 0.07, 0.62));
  return {
    topLift: 0.55 * top,
    topBack: -0.9 * top,
    topTilt: 0.7 * top,
    topOpacity: 1 - top,
    topVisible: progress < 1,
    sides: [side(0), side(1), side(2), side(3)],
  };
}

export interface LidPlacement {
  lid: [number, number, number];
  lidTilt: number;
  /** Tissue fold for the left and right sheet, 0–1. */
  tissue: [number, number];
  glow: number;
}

/** `boxHeight` and `boxDepth` place the lid on the felt behind the box. */
export function lidAt(progress: number, boxHeight: number, boxDepth: number): LidPlacement {
  const s = clamp01(progress) * LID_SECONDS;
  const lift = easeOut(within(s, 0, 0.34));
  const away = easeInOut(within(s, 0.34, 0.6));
  let lid: [number, number, number];
  let lidTilt: number;
  if (s <= 0.34) {
    lid = [0, 0.34 * lift, 0];
    lidTilt = -0.12 * lift;
  } else {
    lid = [0, 0.34 - (0.34 + boxHeight - 0.03) * easeIn(away) + 0.25 * Math.sin(away * Math.PI), -(boxDepth + 0.16) * away];
    lidTilt = -0.12 * (1 - away);
  }
  return {
    lid,
    lidTilt,
    tissue: [easeOut(within(s, 0.56, 0.6)), easeOut(within(s, 0.65, 0.6))],
    glow: easeOut(within(s, 0.49, 0.9)),
  };
}

/** How wide the risen things fan out: three fit across the box, more spread further. */
export const fanWidth = (count: number) => (count <= 3 ? 0.9 : 0.9 + (count - 3) * 0.22);

export interface ItemPlacement {
  /** Position as an offset from where it lies in the box, unless `absolute`. */
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  opacity: number;
  visible: boolean;
}

/**
 * One thing from the box: `home` is where it lies inside, `yaw` how it lies.
 * `rise` and `handoff` are the pose's `items` and `handoff`.
 */
export function itemAt(
  rise: number,
  handoff: number,
  index: number,
  count: number,
  home: [number, number, number],
  yaw: number,
): ItemPlacement {
  const s = clamp01(rise) * itemsSeconds(count);
  const k = easeOutBack(within(s, index * 0.13, 0.95));
  const spread = count > 1 ? index / (count - 1) - 0.5 : 0;
  // Up out of the box, fanned across, tilted to face the camera.
  const risen: [number, number, number] = [
    home[0] + (spread * fanWidth(count) - home[0]) * k,
    home[1] + (0.66 - Math.abs(spread) * 0.12) * k,
    home[2] + (0.12 - home[2]) * k,
  ];
  const h = easeIn(within(clamp01(handoff) * handoffSeconds(count), index * 0.07, 0.5));
  return {
    position: [risen[0] * (1 + 0.5 * h), risen[1] + 0.25 * h, risen[2] + 1.5 * h],
    rotation: [1.02 * k, yaw * (1 - k) - spread * 0.5 * k, -spread * 0.16 * k],
    scale: 1 + 0.25 * k + 0.9 * h,
    opacity: 1 - h,
    visible: handoff < 1,
  };
}

/* ---------- Mixing ---------- */

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  const k = clamp01(t);
  return {
    ribbon: a.ribbon + (b.ribbon - a.ribbon) * k,
    paper: a.paper + (b.paper - a.paper) * k,
    lid: a.lid + (b.lid - a.lid) * k,
    items: a.items + (b.items - a.items) * k,
    handoff: a.handoff + (b.handoff - a.handoff) * k,
  };
}

export function mixCamera(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const k = clamp01(t);
  const m = (x: number, y: number) => x + (y - x) * k;
  return {
    elevation: m(a.elevation, b.elevation),
    radius: m(a.radius, b.radius),
    target: [m(a.target[0], b.target[0]), m(a.target[1], b.target[1]), m(a.target[2], b.target[2])],
  };
}
