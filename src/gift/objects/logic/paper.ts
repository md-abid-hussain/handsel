/**
 * Small pure helpers for the paper objects: tearing a coupon, the ticket's
 * link, and splitting a sign-off from the giver's name.
 */

/** How far (CSS px) a coupon must be pulled sideways before it tears off, for a coupon this wide. */
export function tearDistance(width: number): number {
  return Math.min(140, Math.max(72, width * 0.36));
}

/** 0 while untouched, 1 at the point the perforation gives. Only pulling right tears. */
export function tearProgress(dx: number, width: number): number {
  if (!(dx > 0)) return 0;
  return Math.min(1, dx / tearDistance(width));
}

/** The link only when it is a well-formed https URL; anything else is dropped. */
export function safeHttpsUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:" || !url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The host to show next to a link, so the person knows where it goes. */
export function linkHost(href: string): string {
  try {
    return new URL(href).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * The lines under a letter: the sign-off, then the giver's name unless the
 * sign-off already has it.
 */
export function signoffLines(signoff: string, from: string): string[] {
  const s = signoff.trim();
  const name = from.trim();
  if (!s) return name ? [name] : [];
  if (!name || s.toLowerCase().includes(name.toLowerCase())) return [s];
  return [s, name];
}
