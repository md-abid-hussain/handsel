/** What the gift routes share. */
import type { MediaStore } from "./media.ts";
import type { GiftStore } from "./store.ts";

/** A room event the gift server causes; the hub stamps the time. */
export type GiftRoomEvent = { k: "redeem"; objectId: string; index: number } | { k: "unlock"; objectId: string };

export interface GiftsContext {
  now: () => number;
  /** The caller's address, for rate limiting only. */
  clientIp: (request: Request) => string;
  store: GiftStore;
  media: MediaStore;
  /** Tells the gift's live room; never throws. */
  emit: (roomId: string, event: GiftRoomEvent) => Promise<void>;
  /** Deletes the gift's live room and its log (closing its sockets). May throw; the delete is then retried by the caller. */
  forgetRoom: (roomId: string) => Promise<void>;
}
