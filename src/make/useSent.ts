import { useSyncExternalStore } from "react";
import { NO_SENT, sentSnapshot, subscribeSent, type SentGift } from "./sent";

/** The gifts sent from this browser, newest first; re-renders when the list changes. */
export function useSentGifts(): SentGift[] {
  return useSyncExternalStore(subscribeSent, sentSnapshot, () => NO_SENT);
}
