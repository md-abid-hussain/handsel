/**
 * The front page's story as poses of the one parcel: where the scroll is
 * (a "beat", one per section) decides how far it is opened or packed, where
 * the camera stands and which side of the screen the parcel sits on.
 * Pure, so it can be tested and scrubbed both ways.
 */
import { OPENED, VIEWS, WRAPPED, clamp01, mixCamera, mixPose, smooth, type CameraPose, type Pose } from "../parcel3d/pose";

export type Layout = "wide" | "narrow";

/** Where the parcel sits in the picture: shifts as fractions of the screen (right, up) and a zoom out. */
export interface Frame {
  x: number;
  y: number;
  zoom: number;
}

export interface Moment {
  pose: Pose;
  camera: CameraPose;
  frame: Frame;
}

interface Key {
  at: number;
  pose: Partial<Pose>;
  camera: CameraPose;
  wide: Frame;
  narrow: Frame;
}

/** The sections, in order; each one's beat is its index. */
export const BEATS = ["hero", "inside", "packed", "link", "opened", "reply", "uses", "safe", "close"] as const;
export type Beat = (typeof BEATS)[number];
export const beatOf = (name: Beat) => BEATS.indexOf(name);

const FAR: CameraPose = { elevation: 55, radius: 1.2, target: [0, 0.18, 0.02] };
const OPEN_HIGH: CameraPose = { elevation: 72, radius: 1.35, target: [0, 0.3, -0.04] };
/** Into the open box, far enough back that what rose out is in the picture too. */
/** Over the parcel as the paper comes away, back far enough that the lifting top stays in the picture. */
const TEAR: CameraPose = { elevation: 62, radius: 1.2, target: [0, 0.2, 0.02] };
const INSIDE: CameraPose = { elevation: 58, radius: 1.3, target: [0, 0.34, 0] };

const right: Frame = { x: 0.2, y: 0, zoom: 1.3 };
const left: Frame = { x: -0.21, y: 0, zoom: 1.3 };
const centre: Frame = { x: 0, y: 0.04, zoom: 1.3 };
/** On a phone the parcel sits in the top part of the screen, the paper below it. */
const up: Frame = { x: 0, y: 0.2, zoom: 1.2 };
const upFar: Frame = { x: 0, y: 0.24, zoom: 1.28 };

const OPEN_EMPTY: Partial<Pose> = { ribbon: 1, paper: 1, lid: 1, items: 0 };

const KEYS: Key[] = [
  { at: 0, pose: WRAPPED, camera: VIEWS.hero, wide: { ...right, zoom: 1.12 }, narrow: up },
  // Let's look inside: ribbon off, paper away, lid up, things rise.
  { at: 0.3, pose: { ribbon: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 0.6, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: { ...left, x: 0 }, narrow: up },
  { at: 1, pose: OPENED, camera: INSIDE, wide: left, narrow: up },
  // Packed, wrapped, tied: the opening run backwards.
  { at: 1.35, pose: OPEN_EMPTY, camera: INSIDE, wide: left, narrow: up },
  { at: 1.6, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: { ...right, x: 0 }, narrow: up },
  { at: 1.82, pose: { ribbon: 1 }, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 2, pose: WRAPPED, camera: VIEWS.hero, wide: right, narrow: up },
  // One link: it sits there, wrapped, a little further off.
  { at: 3, pose: WRAPPED, camera: FAR, wide: left, narrow: upFar },
  // They open it.
  { at: 3.35, pose: { ribbon: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 3.7, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 4, pose: OPEN_EMPTY, camera: INSIDE, wide: right, narrow: up },
  // What they did: everything out.
  { at: 5, pose: OPENED, camera: INSIDE, wide: left, narrow: up },
  { at: 6, pose: OPENED, camera: OPEN_HIGH, wide: centre, narrow: upFar },
  // Your turn: packed again by the end.
  { at: 7, pose: OPEN_EMPTY, camera: INSIDE, wide: right, narrow: up },
  { at: 7.5, pose: { ribbon: 1 }, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 8, pose: WRAPPED, camera: VIEWS.hero, wide: { x: 0, y: 0.1, zoom: 1.25 }, narrow: up },
];

const full = (pose: Partial<Pose>): Pose => ({ ...WRAPPED, ...pose });

function momentOf(key: Key, layout: Layout): Moment {
  return { pose: full(key.pose), camera: key.camera, frame: layout === "wide" ? key.wide : key.narrow };
}

/**
 * The parcel at a beat. `stepped` (for reduced motion) shows only the
 * section's own still state, with nothing in between.
 */
export function momentAt(beat: number, layout: Layout, stepped = false): Moment {
  const last = KEYS[KEYS.length - 1] as Key;
  const b = stepped ? Math.round(Math.min(Math.max(beat, 0), last.at)) : beat;
  let i = 0;
  while (i < KEYS.length - 1 && (KEYS[i + 1] as Key).at <= b) i++;
  const a = KEYS[i] as Key;
  const next = KEYS[i + 1];
  if (!next || b <= a.at) return momentOf(a, layout);
  const t = smooth(clamp01((b - a.at) / (next.at - a.at)));
  const from = momentOf(a, layout);
  const to = momentOf(next, layout);
  return {
    pose: mixPose(from.pose, to.pose, t),
    camera: mixCamera(from.camera, to.camera, t),
    frame: {
      x: from.frame.x + (to.frame.x - from.frame.x) * t,
      y: from.frame.y + (to.frame.y - from.frame.y) * t,
      zoom: from.frame.zoom + (to.frame.zoom - from.frame.zoom) * t,
    },
  };
}

/**
 * The beat for a scroll position: `mid` is the middle of the screen, in
 * page pixels; `centres` the middle of each section, in order. Beat i is
 * when section i's middle is at the middle of the screen.
 */
export function beatAt(mid: number, centres: readonly number[]): number {
  const first = centres[0];
  if (first === undefined || mid <= first) return 0;
  for (let i = 0; i < centres.length - 1; i++) {
    const a = centres[i] as number;
    const b = centres[i + 1] as number;
    if (mid < b) return i + (b > a ? (mid - a) / (b - a) : 1);
  }
  return centres.length - 1;
}

/** The visitor opened the hero parcel themselves: keep what they did until the story catches up. */
export function keepOpened(story: Pose, theirs: Pose | null, beat: number): Pose {
  if (!theirs || beat >= 1) return story;
  return {
    ribbon: Math.max(story.ribbon, theirs.ribbon),
    paper: Math.max(story.paper, theirs.paper),
    lid: Math.max(story.lid, theirs.lid),
    items: Math.max(story.items, theirs.items),
    handoff: 0,
  };
}
