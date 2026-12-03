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

/** Scripts written without spaces between words, where a name has no word boundary to look for. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

/** Case and accents ignored ("Zoë" is "zoe"), runs of space made one. */
function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Whether `word` stands on its own in `text`, not inside a longer word. Punctuation counts as a boundary. */
function hasWord(text: string, word: string): boolean {
  if (!word) return false;
  if (UNSPACED.test(word)) return text.includes(word);
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "u").test(text);
}

/**
 * Whether a sign-off already names the sender: their whole name, or the
 * first word of it, as a word of its own ("Love, Sam" for "Sam Lee"; not
 * "Samantha's brother" for "Sam"). A first word of one letter does not count
 * alone: an initial is too easily an ordinary word ("A big hug" for "A Lee").
 */
export function namesSender(signoff: string, from: string): boolean {
  const s = fold(signoff);
  const name = fold(from);
  if (!s || !name) return false;
  if (hasWord(s, name)) return true;
  const first = (name.split(" ")[0] ?? "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  return first !== name && [...first].length >= 2 && hasWord(s, first);
}

/**
 * The lines under a letter: the sign-off, then the giver's name unless the
 * sign-off already names them.
 */
export function signoffLines(signoff: string, from: string): string[] {
  const s = signoff.trim();
  const name = from.trim();
  if (!s) return name ? [name] : [];
  if (!name || namesSender(s, name)) return [s];
  return [s, name];
}
