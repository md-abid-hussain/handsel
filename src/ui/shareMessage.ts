/**
 * The few words that travel with a gift's link when the sender passes it
 * on: by WhatsApp, by email or through the device's own share menu.
 */

export interface ShareWords {
  /** Who the gift is for. */
  to: string;
  /** Who made it, for the end of an email. */
  from: string;
  url: string;
  /** When a time-locked gift can be opened, written to follow "opens" ("on Friday 25 December at 9:00", "today at 15:00"). */
  opensOn?: string | null;
  /** They have opened it already: the link is sent again, for keeping. */
  again?: boolean;
}

export interface ShareMessage {
  /** One line for a chat, without the link. */
  line: string;
  /** The same line with the link, for apps that take one block of text. */
  text: string;
  subject: string;
  /** A short email, link included. */
  body: string;
}

export function shareMessage({ to, from, url, opensOn, again }: ShareWords): ShareMessage {
  const name = to.trim();
  // The same words in a chat ("Mira, I've…") and in an email under "Hi Mira,".
  let said: string;
  let line: string;
  if (again) {
    said = "Here is the link to your gift again, for whenever you want to go back to it.";
    line = name ? `${name}, here${said.slice(4)}` : said;
  } else {
    said = opensOn
      ? `I've wrapped a little something for you. It opens ${opensOn}, so keep this link until then.`
      : "I've wrapped a little something for you. Open it when you have a quiet moment.";
    line = name ? `${name}, ${said}` : said;
  }
  const signoff = from.trim();
  return {
    line,
    text: `${line}\n${url}`,
    subject: again ? "The link to your gift" : "I wrapped a little something for you",
    body: [name ? `Hi ${name},` : "Hi,", "", said, "", url, ...(signoff ? ["", signoff] : [])].join("\n"),
  };
}

/** Opens WhatsApp (app or web) with the message ready to send to whoever they pick. */
export function whatsappHref(message: ShareMessage): string {
  return `https://wa.me/?text=${encodeURIComponent(message.text)}`;
}

/** Opens the person's own email app with a new message ready to address. */
export function mailtoHref(message: ShareMessage): string {
  return `mailto:?subject=${encodeURIComponent(message.subject)}&body=${encodeURIComponent(message.body)}`;
}

/** What the device's share menu is given. */
export function shareData(message: ShareMessage, url: string): ShareData {
  return { title: message.subject, text: message.line, url };
}

/** True where the device has a share menu that will take this link. */
export function canShareNatively(data: ShareData, nav: Pick<Navigator, "share" | "canShare"> | undefined = globalThis.navigator): boolean {
  if (!nav || typeof nav.share !== "function") return false;
  if (typeof nav.canShare !== "function") return true;
  try {
    return nav.canShare(data);
  } catch {
    return false;
  }
}

export type ShareOutcome = "shared" | "cancelled" | "failed";

/** Opens the share menu and says how it ended. Closing the menu is not a failure. */
export async function shareNatively(data: ShareData, nav: Pick<Navigator, "share"> = globalThis.navigator): Promise<ShareOutcome> {
  try {
    await nav.share(data);
    return "shared";
  } catch (error) {
    return (error as { name?: unknown } | null)?.name === "AbortError" ? "cancelled" : "failed";
  }
}
