import { useEffect, useRef } from "react";
import type { Gift } from "../../shared/gift";
import { lookOf } from "../gift/wrapping";
import { TEAR } from "../tear/tuning";
import { wholeTop, wrappedSides } from "./faces";
import { giftItems } from "./giftFaces";
import { OPENED, VIEWS, fanWidth } from "./pose";
import { ParcelScene } from "./scene";
import { RECOVERY } from "./recovery";

/** How much faster than the opening the packing runs, so it is over in about three and a half seconds. */
export const PACK_SPEED = 1.45;

interface PackingTableProps {
  gift: Gift;
  /** Called once: when it is tied (after a short beat), or at once if the table cannot be drawn. */
  onDone(): void;
}

/**
 * The sender's gift packed on the table: their things go down into the box,
 * the tissue folds over, the lid goes on, their paper wraps round, their
 * ribbon ties and the tag with both names lands on top. Nothing to touch.
 */
export function PackingTable({ gift, onDone }: PackingTableProps) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const container = ref.current;
    if (!container) return;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      done.current();
    };
    let scene: ParcelScene;
    let gone = 0;
    try {
      const look = lookOf(gift.wrapping);
      scene = new ParcelScene({
        container,
        top: wholeTop(look.paper),
        sides: wrappedSides(look.paper),
        items: giftItems(gift),
        lowPower: window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 720,
        ribbonColor: look.ribbonColor,
        tag: { to: gift.to, from: gift.from },
        stripHalfWidth: TEAR.halfWidth,
        reducedMotion: false,
        callbacks: {
          onBowPull() {},
          onTearFront() {},
          onTearEnd() {},
          onTearSpeed() {},
          // The drawing context was taken: an empty table is not worth waiting at, so go on.
          onContextLost: () => {
            gone = window.setTimeout(finish, RECOVERY.flatAfterMs);
          },
          onContextRestored: () => window.clearTimeout(gone),
        },
      });
    } catch {
      // No WebGL: nothing to show, so nothing to wait for.
      finish();
      return;
    }
    if (import.meta.env.DEV) (window as unknown as { __scene?: ParcelScene }).__scene = scene;
    // Everything out and risen above the open box, as it was on the review page.
    scene.setPose(OPENED);
    // High in the picture, leaving the bottom of the screen to the words.
    const narrow = window.innerWidth < 720;
    scene.setFrame(0, narrow ? 0.14 : 0.1, narrow ? 1.25 : 1.35);
    const back = 1 + Math.max(0, gift.objects.length - 3) * 0.12 + (fanWidth(gift.objects.length) - 0.9) * 0.2;
    scene.setCamera({ ...VIEWS.open, radius: VIEWS.open.radius * back * (narrow ? 1.25 : 1.35) });
    let timer = 0;
    void scene.pack(false, PACK_SPEED).then(() => {
      timer = window.setTimeout(finish, 450);
    });
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(gone);
      scene.dispose();
    };
  }, [gift]);

  return <div ref={ref} className="packing-table" aria-hidden="true" />;
}
