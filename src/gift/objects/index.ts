/**
 * The things that come out of the gift box: a letter, promise coupons, a
 * music box and tickets, each drawn as the paper object it is.
 */
import "./objects.css";

export { GiftContents, GiftObjectView, tiltFor } from "./GiftObjectView";
export type { GiftContentsProps, GiftObjectViewProps } from "./GiftObjectView";
export type { GiftObjectEvent, GiftObjectEventHandler, GiftObjectEventKind, GiftObjectMode } from "./types";
export { giftMelody } from "./logic/melody";
export { CRANK_DISTANCE_PER_TURN } from "./logic/crank";
