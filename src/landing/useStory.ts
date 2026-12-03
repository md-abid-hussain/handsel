import { useEffect, useRef, type RefObject } from "react";
import type { ParcelControl } from "../parcel3d/Parcel3D";
import { WRAPPED, mixCamera, smooth, type CameraPose, type Pose } from "../parcel3d/pose";
import { beatAt, keepOpened, momentAt, spansOf, type Layout, type Span } from "./story";

/** How much of the first stretch the camera takes to come from where the visitor left it. */
const HANDOVER = 0.3;

/** The story starts where the hero zone ends, so taking the parcel over is seamless. */
export function storyBeat(beat: number): number {
  return beat < 1 ? Math.max(0, (beat - HERO_ZONE) / (1 - HERO_ZONE)) : beat;
}

/** Below this beat the parcel is the visitor's to open; above it the scroll poses it. */
export const HERO_ZONE = 0.15;

interface Options {
  control: RefObject<ParcelControl | null>;
  sections: RefObject<Array<HTMLElement | null>>;
  reduced: boolean;
  /** True once the scene is running; the story starts then. */
  ready: boolean;
  /** Told whether the parcel is in the visitor's hands (the canvas takes touches only then). */
  onLive(live: boolean): void;
}

/**
 * Drives the one parcel from the scroll: each frame the page has moved, the
 * beat is worked out from where the sections are and the scene is posed to
 * match. At the very top the visitor can open it themselves; scrolling away
 * takes it from them, and coming back wraps it again.
 */
export function useStory({ control, sections, reduced, ready, onLive }: Options) {
  const liveRef = useRef(onLive);
  liveRef.current = onLive;

  useEffect(() => {
    if (!ready) return;
    let frame = 0;
    let spans: Span[] = [];
    let layout: Layout = "wide";
    let held = false;
    let theirs: Pose | null = null;
    let heldCamera: CameraPose | null = null;
    let framedFor: Layout | null = null;

    // The part of the screen the story's words scroll through: all of it on a
    // wide screen; below the pinned stage on a phone.
    let viewTop = 0;
    let viewHeight = window.innerHeight;
    const middle = () => window.scrollY + viewTop + viewHeight / 2;

    const measure = () => {
      layout = window.matchMedia("(min-width: 900px)").matches ? "wide" : "narrow";
      // Words count as in view from halfway down the fade under the picture.
      const stage = document.querySelector(".land-stage");
      const picture = stage?.querySelector(".parcel3d, .parcel");
      if (layout === "narrow" && stage && picture) {
        const end = picture.getBoundingClientRect().bottom;
        viewTop = Math.max(0, end + (stage.getBoundingClientRect().bottom - end) / 2);
      } else viewTop = 0;
      viewHeight = Math.max(1, window.innerHeight - viewTop);
      const boxes = (sections.current ?? []).map((el) => {
        if (!el) return { top: 0, height: 0 };
        const rect = el.getBoundingClientRect();
        return { top: rect.top + window.scrollY, height: rect.height };
      });
      spans = spansOf(boxes, viewHeight);
      // The first beat is the top of the page, whatever the hero's height.
      const top = viewTop + viewHeight / 2;
      if (spans[0]) spans[0] = { start: top, end: top };
    };

    const update = () => {
      frame = 0;
      const c = control.current;
      if (!c) return;
      const beat = beatAt(middle(), spans);
      const moment = momentAt(storyBeat(beat), layout, reduced, window.innerWidth);
      if (beat <= HERO_ZONE) {
        // The visitor's: the page leaves the framing alone (opening it reframes it), unless the layout changed.
        if (layout !== framedFor) {
          framedFor = layout;
          c.scene.setFrame(moment.frame.x, moment.frame.y, moment.frame.zoom);
        }
        if (held) {
          c.scene.setFrame(moment.frame.x, moment.frame.y, moment.frame.zoom);
          held = false;
          theirs = null;
          c.scene.setCamera({ ...moment.camera, radius: moment.camera.radius * moment.frame.zoom });
          c.rewrap();
          liveRef.current(true);
        }
        return;
      }
      c.scene.setFrame(moment.frame.x, moment.frame.y, moment.frame.zoom);
      framedFor = null;
      if (!held) {
        held = true;
        const pose = c.scene.getPose();
        theirs = pose.ribbon > 0 ? pose : null;
        heldCamera = c.scene.getCamera();
        c.hold();
        liveRef.current(false);
      }
      if (beat >= 1) theirs = null;
      const pose = keepOpened(moment.pose, theirs, beat);
      c.scene.setPose(pose);
      const camera = { ...moment.camera, radius: moment.camera.radius * moment.frame.zoom };
      // Wherever the visitor left the camera, it eases into the story rather than jumping.
      const s = storyBeat(beat);
      c.scene.setCamera(heldCamera && s < HANDOVER ? mixCamera(heldCamera, camera, smooth(s / HANDOVER)) : camera);
      // Mend the paper while it is off the parcel, so the next wrapping is whole.
      if (pose.paper >= 1) c.freshPaper();
    };

    const request = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const remeasure = () => {
      measure();
      request();
    };

    measure();
    const c = control.current;
    if (c) {
      const first = momentAt(0, layout, reduced, window.innerWidth);
      c.scene.setFrame(first.frame.x, first.frame.y, first.frame.zoom);
      framedFor = layout;
      c.scene.setCamera({ ...first.camera, radius: first.camera.radius * first.frame.zoom });
      c.scene.setPose(WRAPPED);
    }
    request();
    const observer = new ResizeObserver(remeasure);
    // Things in the story change size (the letter unfolds), which moves every section below.
    const story = sections.current?.[0]?.parentElement;
    if (story) observer.observe(story);
    window.addEventListener("scroll", request, { passive: true });
    window.addEventListener("resize", remeasure);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("scroll", request);
      window.removeEventListener("resize", remeasure);
    };
  }, [control, sections, reduced, ready]);
}
