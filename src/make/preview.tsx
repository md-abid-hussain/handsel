/**
 * The one place the make flow shows a finished object in miniature, and
 * picks the melody a gift plays.
 *
 * The miniature is the recipient's own object (GiftObjectView in "preview"
 * mode), laid out at a fixed width and drawn smaller to fit whatever slot it
 * is given, so it keeps its proportions in the box on the making screen.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Gift, GiftObject, Wrapping } from "../../shared/gift";
import type { Melody } from "../audio";
import { GiftObjectView, giftMelody } from "../gift/objects";

interface ObjectPreviewProps {
  object: GiftObject;
  gift: Gift;
}

/** The width each kind of object is laid out at before it is scaled to its slot, CSS px. */
const DESIGN_WIDTH: Partial<Record<GiftObject["type"], number>> = {
  letter: 250,
  coupons: 270,
  musicbox: 300,
  ticket: 290,
  photos: 260,
  voice: 260,
};

export function ObjectPreview({ object, gift }: ObjectPreviewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ scale: number; height: number } | null>(null);
  const width = DESIGN_WIDTH[object.type] ?? 280;

  useLayoutEffect(() => {
    const outer = frame.current;
    const content = inner.current;
    if (!outer || !content) return;
    const measure = () => {
      const scale = outer.clientWidth / width;
      const height = content.offsetHeight * scale;
      if (!(scale > 0)) return;
      setFit((was) => (was && Math.abs(was.scale - scale) < 0.002 && Math.abs(was.height - height) < 0.5 ? was : { scale, height }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(outer);
    observer.observe(content);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div ref={frame} className="mk-mini" style={{ height: fit?.height, visibility: fit ? undefined : "hidden" }}>
      <div ref={inner} className="mk-mini-inner" style={{ width, transform: `scale(${fit?.scale ?? 1})` }} inert>
        <GiftObjectView object={object} gift={gift} mode="preview" />
      </div>
    </div>
  );
}

interface SidePreviewProps {
  /** Who the gift is for, for the heading "How Sam finds it"; empty if not known yet. */
  to: string;
  gift: Gift;
  objects: GiftObject[];
  /** Said in place of the preview while there is nothing to show. */
  blank: string;
  children?: ReactNode;
}

/**
 * Beside a step, on a wide screen: what is being made, as the recipient
 * will find it in the box. Hidden on narrow screens, where the step itself
 * is all there is room for; anything in `children` shows at every size.
 */
export function SidePreview({ to, gift, objects, blank, children }: SidePreviewProps) {
  const label = to ? `How ${to} finds it` : "How they find it";
  return (
    <aside className="mk-media-side" aria-label={label}>
      <div className="mk-side-preview" aria-hidden="true">
        <p className="mk-side-label">{label}</p>
        {objects.length > 0 ? (
          <div className="grid gap-6">
            {objects.map((object) => (
              <ObjectPreview key={object.id} object={object} gift={gift} />
            ))}
          </div>
        ) : (
          <p className="mk-side-blank">{blank}</p>
        )}
      </div>
      {children}
    </aside>
  );
}

/** The melody this gift plays: its own tune if it has one, else the ready-made one. */
export function previewMelody(gift: { wrapping: Wrapping; to?: string }): Melody {
  return giftMelody({ v: 1, to: gift.to?.trim() || "them", from: "", wrapping: gift.wrapping, objects: [] });
}
