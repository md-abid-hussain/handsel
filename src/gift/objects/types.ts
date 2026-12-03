import type { Gift, GiftObject, GiftState } from "../../../shared/gift";

export type GiftObjectEventKind = "unfold" | "redeem" | "reveal" | "crank";

export interface GiftObjectEvent {
  objectId: string;
  kind: GiftObjectEventKind;
  /** The promise's position, for "redeem". */
  index?: number;
}

/**
 * "open": the recipient's fully interactive object.
 * "preview": smaller, static and silent, for the giver's editor.
 */
export type GiftObjectMode = "open" | "preview";

export type GiftObjectEventHandler = (e: GiftObjectEvent) => void;

export interface ObjectProps<O extends GiftObject> {
  object: O;
  gift: Gift;
  preview: boolean;
  /**
   * Set by the table: false while the object lies there (looked at, not
   * used), true while it is picked up. Undefined when there is no table and
   * the object is simply used where it is.
   */
  held?: boolean | undefined;
  /**
   * The saved gift's id. Set, tickets unlock and coupons redeem through the
   * server; unset (a sample, the editor), everything stays in this browser.
   */
  giftId?: string | undefined;
  /** What had happened to the saved gift when the page loaded it. */
  state?: GiftState | undefined;
  onEvent?: GiftObjectEventHandler | undefined;
}
