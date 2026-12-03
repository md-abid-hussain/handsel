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
const OPEN_HIGH: CameraPose = { elevation: 70, radius: 1.3, target: [0, 0.3, -0.04] };
/** Over the parcel as the paper comes away, back far enough that the lifting top stays in the picture. */
const TEAR: CameraPose = { elevation: 62, radius: 1.2, target: [0, 0.2, 0.02] };
/** Into the open box, far enough back that what rose out is in the picture too. */
const INSIDE: CameraPose = { elevation: 58, radius: 1.3, target: [0, 0.34, 0] };

/*
 * On a wide screen the parcel keeps to one side while the words sit on the
 * other, and only changes side between sections, where there is room:
 * right for the hero, what goes in and the packing; left for the link, the
 * opening, what they did and what it's for; right for safety; centred above
 * the closing words.
 */
const right: Frame = { x: 0.2, y: 0, zoom: 1.3 };
const left: Frame = { x: -0.21, y: 0, zoom: 1.3 };
/** What it's for: the box to the left, smaller, leaving the right for the notes. */
const aside: Frame = { x: -0.31, y: 0.04, zoom: 1.9 };
/** The end: the parcel above, the closing words beneath it. */
const above: Frame = { x: 0, y: 0.2, zoom: 1.55 };
/**
 * On a phone the stage is a band pinned at the top of the screen and the
 * words scroll beneath it; the parcel is framed to fit the band.
 */
const up: Frame = { x: 0, y: 0, zoom: 1.1 };
const upFar: Frame = { x: 0, y: 0, zoom: 1.12 };
const upEnd: Frame = { x: 0, y: 0, zoom: 1.05 };

const OPEN_EMPTY: Partial<Pose> = { ribbon: 1, paper: 1, lid: 1, items: 0 };

const KEYS: Key[] = [
  { at: 0, pose: WRAPPED, camera: VIEWS.hero, wide: { ...right, zoom: 1.12 }, narrow: up },
  // Let's look inside: ribbon off, paper away, lid up, things rise.
  { at: 0.3, pose: { ribbon: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 0.6, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 1, pose: OPENED, camera: INSIDE, wide: right, narrow: up },
  // Packed, wrapped, tied: the opening run backwards, tied (tag on top) before the words are read.
  { at: 1.3, pose: OPEN_EMPTY, camera: INSIDE, wide: right, narrow: up },
  { at: 1.5, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 1.68, pose: { ribbon: 1 }, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 1.85, pose: WRAPPED, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 2, pose: WRAPPED, camera: VIEWS.hero, wide: right, narrow: up },
  // One link: it sits there, wrapped, a little further off.
  { at: 3, pose: WRAPPED, camera: FAR, wide: left, narrow: upFar },
  // They open it.
  { at: 3.35, pose: { ribbon: 1 }, camera: TEAR, wide: left, narrow: up },
  { at: 3.7, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: left, narrow: up },
  { at: 4, pose: OPEN_EMPTY, camera: INSIDE, wide: left, narrow: up },
  // What they did: everything out.
  { at: 5, pose: OPENED, camera: INSIDE, wide: left, narrow: up },
  { at: 6, pose: OPENED, camera: OPEN_HIGH, wide: aside, narrow: upFar },
  // Your turn: packed again by the end.
  // In order, as before: the lid goes on, then the paper wraps round, then the ribbon ties.
  { at: 7, pose: OPEN_EMPTY, camera: INSIDE, wide: right, narrow: up },
  { at: 7.3, pose: { ribbon: 1, paper: 1 }, camera: TEAR, wide: right, narrow: up },
  { at: 7.55, pose: { ribbon: 1 }, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 7.8, pose: WRAPPED, camera: VIEWS.hero, wide: right, narrow: up },
  { at: 8, pose: WRAPPED, camera: VIEWS.hero, wide: above, narrow: upEnd },
];

const full = (pose: Partial<Pose>): Pose => ({ ...WRAPPED, ...pose });

function momentOf(key: Key, layout: Layout): Moment {
  return { pose: full(key.pose), camera: key.camera, frame: layout === "wide" ? key.wide : key.narrow };
}

/**
 * A side-by-side screen narrower than a laptop's (a tablet held sideways)
 * has less room beside the words: the parcel stands a little further off.
 */
export function screenZoom(layout: Layout, width: number): number {
  return layout === "wide" && width < 1200 ? 1.12 : 1;
}

/**
 * The parcel at a beat. `stepped` (for reduced motion) shows only the
 * section's own still state, with nothing in between. `width` is the
 * screen's, in CSS pixels (see `screenZoom`).
 */
export function momentAt(beat: number, layout: Layout, stepped = false, width = 1440): Moment {
  const moment = baseMoment(beat, layout, stepped);
  const zoom = screenZoom(layout, width);
  return zoom === 1 ? moment : { ...moment, frame: { ...moment.frame, zoom: moment.frame.zoom * zoom } };
}

function baseMoment(beat: number, layout: Layout, stepped: boolean): Moment {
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

/** Where a section holds its beat: from `start` to `end` of the middle of the screen, in page pixels. */
export interface Span {
  start: number;
  end: number;
}

/**
 * Where each section holds: a section no taller than the screen holds only
 * when its middle is at the middle of the screen; a taller one holds while
 * it fills the screen, so a long section shows one still state throughout.
 */
export function spansOf(sections: ReadonlyArray<{ top: number; height: number }>, screen: number): Span[] {
  return sections.map(({ top, height }) => {
    const half = Math.min(height, screen) / 2;
    return { start: top + half, end: Math.max(top + half, top + height - half) };
  });
}

/**
 * The beat for a scroll position: `mid` is the middle of the screen, in
 * page pixels. Beat i holds over section i's span; between spans it moves
 * on evenly to the next.
 */
export function beatAt(mid: number, spans: readonly Span[]): number {
  const first = spans[0];
  if (!first || mid <= first.end) return 0;
  for (let i = 0; i < spans.length - 1; i++) {
    const here = spans[i] as Span;
    const next = spans[i + 1] as Span;
    if (mid <= here.end) return i;
    if (mid < next.start) return i + (next.start > here.end ? (mid - here.end) / (next.start - here.end) : 1);
  }
  return spans.length - 1;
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
