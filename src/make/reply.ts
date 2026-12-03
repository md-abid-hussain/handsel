/**
 * Wrapping a gift back: called from the recipient's page just before it
 * goes to /make. Kept apart from the make screens so that page can use it
 * without loading them.
 */
import { replyDraft } from "./draft";
import { loadDraft, saveDraft, sessionStore } from "./storage";

/**
 * Prepares the make flow so the next visit to /make starts at step one with
 * For and From already on the tag (both still editable). `to` is who the
 * new gift is for: the person who sent the one just opened.
 *
 * If this tab already holds an unsent box with something in it, that box is
 * kept as it is and the names are not applied: see `replyDraft`.
 */
export function startReplyGift(names: { to: string; from: string }): void {
  const storage = sessionStore();
  saveDraft(storage, replyDraft(loadDraft(storage), names));
}
