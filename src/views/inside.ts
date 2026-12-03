/** Says in a few words what is in a gift, for people who hear the page rather than see it. No DOM here. */
import type { Gift, GiftObject } from "../../shared/gift";

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six"];

function count(n: number, one: string, many: string): string {
  return `${NUMBER_WORDS[n] ?? String(n)} ${n === 1 ? one : many}`;
}

function phrase(object: GiftObject): string {
  switch (object.type) {
    case "letter":
      return "a letter";
    case "coupons":
      return count(object.promises.length, "promise", "promises");
    case "ticket":
      return "a ticket";
    case "photos":
      return count(object.photos.length, "photo", "photos");
    case "voice":
      return "a voice note";
    case "musicbox":
      return "a music box";
  }
}

/** "a letter, three promises and a ticket" */
export function describeInside(gift: Pick<Gift, "objects">): string {
  const parts: string[] = [];
  let tickets = 0;
  for (const object of gift.objects) {
    if (object.type === "ticket") tickets++;
    else parts.push(phrase(object));
  }
  if (tickets > 0) parts.push(tickets === 1 ? "a ticket" : count(tickets, "ticket", "tickets"));
  if (parts.length === 0) return "nothing yet";
  if (parts.length === 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}
