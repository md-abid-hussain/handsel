import type { Gift, GiftObject } from "../../../shared/gift";
import { Coupons } from "./Coupons";
import { Letter } from "./Letter";
import { MusicBox } from "./MusicBox";
import { Placeholder } from "./Placeholder";
import { GiftTable } from "./Table";
import { Ticket } from "./Ticket";
import type { GiftObjectEventHandler, GiftObjectMode, ObjectProps } from "./types";

export interface GiftObjectViewProps {
  object: GiftObject;
  gift: Gift;
  /** "open" (default) for the recipient; "preview" for the giver's editor: smaller, static, silent. */
  mode?: GiftObjectMode;
  /**
   * For the table (GiftContents) only: false while the object lies on the
   * table, true while it is picked up. Leave it out to use the object where
   * it is.
   */
  held?: boolean | undefined;
  onEvent?: GiftObjectEventHandler | undefined;
}

/** One thing from the gift box, drawn as the paper object it is. */
export function GiftObjectView({ object, gift, mode = "open", held, onEvent }: GiftObjectViewProps) {
  const preview = mode === "preview";
  const props = { gift, preview, held: preview ? undefined : held, onEvent: preview ? undefined : onEvent };
  return (
    <div className="gobj" data-mode={mode} data-type={object.type} data-held={preview ? undefined : held}>
      {renderObject(object, props)}
    </div>
  );
}

type SharedProps = Omit<ObjectProps<GiftObject>, "object">;

function renderObject(object: GiftObject, props: SharedProps) {
  switch (object.type) {
    case "letter":
      return <Letter object={object} {...props} />;
    case "coupons":
      return <Coupons object={object} {...props} />;
    case "musicbox":
      return <MusicBox object={object} {...props} />;
    case "ticket":
      return <Ticket object={object} {...props} />;
    case "photos":
    case "voice":
      return <Placeholder object={object} preview={props.preview} />;
  }
}

/** Each object lands a little askew, alternating, the way things come out of a box. */
const TILTS = [-1.2, 1.4, -0.8, 1.1, -1.5, 0.9] as const;

export function tiltFor(index: number): number {
  return TILTS[index % TILTS.length] ?? 0;
}

export interface GiftContentsProps {
  gift: Gift;
  onEvent?: GiftObjectEventHandler | undefined;
}

/**
 * Everything in the box, lying on the table (inside ParcelStage's contents):
 * each thing rises out in turn, and can be picked up to use.
 */
export function GiftContents({ gift, onEvent }: GiftContentsProps) {
  return <GiftTable gift={gift} onEvent={onEvent} />;
}
