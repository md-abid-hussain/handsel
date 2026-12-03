/**
 * What a gift is: the contract between the make-a-gift flow, the server job
 * that writes gifts, storage, and the screens that open them.
 *
 * Loaded by the server under Node's type stripping, so: explicit `.ts` on
 * relative imports, and only erasable TypeScript syntax (no enum, no
 * parameter properties).
 */
import { z } from "zod";

export const PAPER_IDS = ["confetti", "stripes", "stars", "dots", "boughs"] as const;
export type PaperId = (typeof PAPER_IDS)[number];

export const RIBBONS = {
  cranberry: "#C5283D",
  marigold: "#EFA72B",
  navy: "#1C2A4A",
  cream: "#F5EBDD",
  blush: "#F3A9B6",
} as const;
export const RIBBON_IDS = ["cranberry", "marigold", "navy", "cream", "blush"] as const;
export type RibbonId = (typeof RIBBON_IDS)[number];

/** The table the parcel sits on: the page's colours and mood. */
export const BACKDROP_IDS = ["evergreen", "midnight", "cranberry", "oak"] as const;
export type BackdropId = (typeof BACKDROP_IDS)[number];

/** Ready-made melodies shipped with the app (see src/audio). */
export const MELODY_IDS = ["lullaby", "skipping", "wistful", "bouncy"] as const;
export type MelodyId = (typeof MELODY_IDS)[number];

export const GIFT_LIMITS = {
  name: 24,
  about: 400,
  aboutMin: 3,
  letterBody: 600,
  letterSignoff: 40,
  letterUnderline: 48,
  couponsTitle: 40,
  promise: 60,
  promisesMin: 2,
  promisesMax: 4,
  musicBoxTitle: 40,
  ticketTitle: 60,
  ticketDetail: 140,
  ticketCode: 200,
  ticketWhen: 40,
  ticketsMax: 2,
  /** A question only the recipient can answer, guarding a ticket. */
  ticketQuestion: 120,
  ticketAnswer: 40,
  photosMax: 4,
  photoCaption: 80,
  mediaTitle: 40,
  /** Longest voice note, in seconds. */
  voiceSeconds: 45,
  /** Upload size caps in bytes, after the browser has resized or encoded. */
  photoBytes: 400_000,
  voiceBytes: 700_000,
  objectsMax: 6,
  tuneNotesMin: 12,
  tuneNotesMax: 40,
  /** Times a giver may ask for a fresh version of a part, per gift. */
  rerolls: 5,
  /** Days a stored gift is kept (past its opening time, for a time-locked gift), with its media and room log. */
  keepDays: 30,
  /** Most browsers a gift can be limited to (Gift.openLimit). */
  openLimitMax: 20,
} as const;

/* ---------- Tune: a melody the model may write, kept inside one scale ---------- */

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  pentatonic: [0, 2, 4, 7, 9],
} as const;
export type ScaleId = keyof typeof SCALES;

export const BEATS = [0.5, 1, 1.5, 2, 3] as const;

/** [scale degree or null for a rest, length in beats]. Degree 0 is the tonic at `root`. */
const TuneNote = z.tuple([
  z.number().int().min(-4).max(11).nullable(),
  z.union([z.literal(0.5), z.literal(1), z.literal(1.5), z.literal(2), z.literal(3)]),
]);

export const Tune = z.object({
  scale: z.enum(["major", "pentatonic"]),
  /** MIDI note of degree 0. */
  root: z.number().int().min(57).max(72),
  bpm: z.number().int().min(60).max(132),
  notes: z.array(TuneNote).min(GIFT_LIMITS.tuneNotesMin).max(GIFT_LIMITS.tuneNotesMax),
});
export type Tune = z.infer<typeof Tune>;

/** Converts a tune to [midi or null, beats] pairs, the shape the music box plays. */
export function tuneToMidi(tune: Tune): Array<[number | null, number]> {
  const scale = SCALES[tune.scale];
  const size = scale.length;
  return tune.notes.map(([degree, beats]) => {
    if (degree === null) return [null, beats];
    const octave = Math.floor(degree / size);
    const step = scale[((degree % size) + size) % size] ?? 0;
    return [tune.root + octave * 12 + step, beats];
  });
}

/* ---------- Wrapping ---------- */

export const Wrapping = z.object({
  paper: z.enum(PAPER_IDS),
  ribbon: z.enum(RIBBON_IDS),
  /** The ready-made melody to fall back on, and to use when `tune` is null. */
  melody: z.enum(MELODY_IDS),
  /** A melody written for this gift, or null to use `melody`. */
  tune: Tune.nullable(),
  /** The table it sits on. Missing means "evergreen". */
  backdrop: z.enum(BACKDROP_IDS).optional(),
});
export type Wrapping = z.infer<typeof Wrapping>;

/* ---------- Objects in the box ---------- */

const objectId = z.string().regex(/^[a-z0-9]{4,12}$/);
const text = (max: number, min = 1) => z.string().trim().min(min).max(max);

export const LetterObject = z.object({
  type: z.literal("letter"),
  id: objectId,
  body: text(GIFT_LIMITS.letterBody),
  signoff: text(GIFT_LIMITS.letterSignoff, 0),
  /** A short phrase from the body to underline by hand. Missing or not found in the body means none. */
  underline: z.string().trim().max(GIFT_LIMITS.letterUnderline).optional(),
});

export const CouponsObject = z.object({
  type: z.literal("coupons"),
  id: objectId,
  title: text(GIFT_LIMITS.couponsTitle),
  promises: z.array(text(GIFT_LIMITS.promise)).min(GIFT_LIMITS.promisesMin).max(GIFT_LIMITS.promisesMax),
});

/** A little music box that plays the gift's tune again when cranked. */
export const MusicBoxObject = z.object({
  type: z.literal("musicbox"),
  id: objectId,
  title: text(GIFT_LIMITS.musicBoxTitle),
});

/**
 * Something bought elsewhere: a gift card, subscription, booking or receipt.
 * Only ever filled in by the giver; the model never writes a ticket.
 */
export const TicketObject = z.object({
  type: z.literal("ticket"),
  id: objectId,
  title: text(GIFT_LIMITS.ticketTitle),
  detail: text(GIFT_LIMITS.ticketDetail, 0),
  code: text(GIFT_LIMITS.ticketCode, 0),
  /** Empty, or an https link. */
  url: z.union([z.literal(""), z.string().trim().max(500).regex(/^https:\/\/[^\s]+$/)]),
  when: text(GIFT_LIMITS.ticketWhen, 0),
  /**
   * How the recipient gets at the code and link: by scratching foil, or by
   * answering a question only they would know. Missing means scratch.
   * The answer itself is never part of the gift; see SaveGiftRequest.answers.
   */
  lock: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("scratch") }),
      z.object({ kind: z.literal("question"), question: text(GIFT_LIMITS.ticketQuestion) }),
    ])
    .optional(),
  /**
   * Set by the server on a stored gift: which of code and url it is holding
   * back. While sealed, `code` and `url` are empty and come from the unlock
   * endpoint instead.
   */
  sealed: z.object({ code: z.boolean(), url: z.boolean() }).optional(),
});

/** Key of an uploaded photo or recording, as returned by the upload endpoint. */
const mediaKey = z.string().regex(/^[a-z0-9]{16,40}$/);

/** A few photographs of moments shared, each with a line written on it. */
export const PhotosObject = z.object({
  type: z.literal("photos"),
  id: objectId,
  title: text(GIFT_LIMITS.mediaTitle, 0),
  photos: z
    .array(z.object({ key: mediaKey, caption: text(GIFT_LIMITS.photoCaption, 0) }))
    .min(1)
    .max(GIFT_LIMITS.photosMax),
});

/** A short message in the sender's own voice. */
export const VoiceObject = z.object({
  type: z.literal("voice"),
  id: objectId,
  title: text(GIFT_LIMITS.mediaTitle, 0),
  key: mediaKey,
  seconds: z.number().min(1).max(GIFT_LIMITS.voiceSeconds + 5),
});

export const GiftObject = z.discriminatedUnion("type", [
  LetterObject,
  CouponsObject,
  MusicBoxObject,
  TicketObject,
  PhotosObject,
  VoiceObject,
]);
export type GiftObject = z.infer<typeof GiftObject>;
export type LetterObject = z.infer<typeof LetterObject>;
export type CouponsObject = z.infer<typeof CouponsObject>;
export type MusicBoxObject = z.infer<typeof MusicBoxObject>;
export type TicketObject = z.infer<typeof TicketObject>;
export type PhotosObject = z.infer<typeof PhotosObject>;
export type VoiceObject = z.infer<typeof VoiceObject>;
export type GiftObjectType = GiftObject["type"];

/* ---------- The gift ---------- */

const name = text(GIFT_LIMITS.name);

function countOf(objects: GiftObject[], type: GiftObjectType): number {
  return objects.filter((o) => o.type === type).length;
}

export const Gift = z
  .object({
    v: z.literal(1),
    to: name,
    from: name,
    wrapping: Wrapping,
    objects: z.array(GiftObject).min(1).max(GIFT_LIMITS.objectsMax),
    /** If set, the server will not hand over the contents before this moment (ISO 8601, UTC). */
    openAt: z.string().datetime().optional(),
    /**
     * If set, only this many browsers can open the gift: the first ones to load
     * it each take a place and can come back; later ones get a
     * LimitReachedGiftResponse. Missing means anyone with the link.
     */
    openLimit: z.number().int().min(1).max(GIFT_LIMITS.openLimitMax).optional(),
  })
  .refine((g) => new Set(g.objects.map((o) => o.id)).size === g.objects.length, "object ids must be unique")
  .refine(
    (g) =>
      countOf(g.objects, "letter") <= 1 &&
      countOf(g.objects, "coupons") <= 1 &&
      countOf(g.objects, "musicbox") <= 1 &&
      countOf(g.objects, "photos") <= 1 &&
      countOf(g.objects, "voice") <= 1 &&
      countOf(g.objects, "ticket") <= GIFT_LIMITS.ticketsMax,
    "too many objects of one kind",
  );
export type Gift = z.infer<typeof Gift>;

/* ---------- Making a gift: request and streamed events ---------- */

export const GenerateRequest = z.object({
  to: name,
  from: name,
  /** The giver's own words about the person. Treated as data, never as instructions. */
  about: z.string().trim().min(GIFT_LIMITS.aboutMin).max(GIFT_LIMITS.about),
});
export type GenerateRequest = z.infer<typeof GenerateRequest>;

export const REROLL_TARGETS = ["letter", "coupons", "tune", "wrapping"] as const;
export type RerollTarget = (typeof REROLL_TARGETS)[number];

export const RerollRequest = z.object({
  gift: Gift,
  about: GenerateRequest.shape.about,
  target: z.enum(REROLL_TARGETS),
});
export type RerollRequest = z.infer<typeof RerollRequest>;

export const GENERATE_STEPS = ["wrapping", "letter", "coupons", "tune"] as const;
export type GenerateStep = (typeof GENERATE_STEPS)[number];

export type GenerateErrorCode = "bad_request" | "declined" | "rate_limited" | "unavailable";

/**
 * Sent as server-sent events over the POST response: one JSON object per
 * `data:` line. A stream always ends with exactly one `done` or `error`.
 */
export type GenerateEvent =
  | { type: "step"; step: GenerateStep; status: "started" | "done" }
  /** The letter's body, as it is being written. Concatenate in order. */
  | { type: "letter-delta"; text: string }
  | { type: "wrapping"; wrapping: Wrapping }
  /** A finished object. On a re-roll it replaces the object with the same id. */
  | { type: "object"; object: GiftObject }
  /** `template` means it was built from ready-made parts, without the model. */
  | { type: "done"; gift: Gift; source: "model" | "template" }
  | { type: "error"; code: GenerateErrorCode; message: string };

/* ---------- Saving and loading ---------- */

export const SaveGiftRequest = z.object({
  gift: Gift,
  /** Answers to ticket questions, by ticket id. Kept on the server, never returned. */
  answers: z.record(z.string(), z.string().trim().min(1).max(GIFT_LIMITS.ticketAnswer)).optional(),
});
export interface SaveGiftResponse {
  /** Same format as a room id; the gift's live room uses this id too. */
  id: string;
  /**
   * The sender's secret for this gift, returned only here, once. Send it as
   * `Authorization: Bearer <ownerKey>` to delete the gift (DELETE) or to load
   * it without taking one of its places (GET). The server keeps only a hash,
   * so it cannot be shown again. Present from the server version that added
   * deletion; optional for older servers.
   */
  ownerKey?: string;
}
/** What has happened to a gift since it was sent. */
export interface GiftState {
  /** Coupon indexes redeemed, by coupons object id. */
  redeemed: Record<string, number[]>;
  /** Ticket ids whose code and link have been handed over. */
  unlocked: string[];
}

export interface LoadGiftResponse {
  id: string;
  gift: Gift;
  /** Epoch milliseconds. */
  createdAt: number;
  state?: GiftState;
}

/** Returned instead of the gift while a time lock holds: enough to show the wrapped parcel. */
export interface LockedGiftResponse {
  id: string;
  locked: true;
  openAt: string;
  to: string;
  from: string;
  wrapping: Wrapping;
}

/**
 * Returned instead of the gift to a browser beyond the gift's openLimit (or one
 * that sent no client id): enough to show the wrapped parcel and say it has
 * already been opened by as many people as it allows. Never any contents.
 */
export interface LimitReachedGiftResponse {
  id: string;
  limitReached: true;
  openLimit: number;
  to: string;
  from: string;
  wrapping: Wrapping;
}

export const UnlockRequest = z.object({
  objectId: z.string(),
  /** Required when the ticket's lock is a question. */
  answer: z.string().trim().max(GIFT_LIMITS.ticketAnswer).optional(),
});
export interface UnlockResponse {
  code: string;
  url: string;
}
export interface UnlockRefusal {
  /** limit_reached: the gift has an openLimit and this browser holds no place. */
  error: "wrong_answer" | "too_many_tries" | "not_found" | "locked" | "limit_reached";
  /** Tries left before a pause, when the answer was wrong. */
  triesLeft?: number;
}

export const RedeemRequest = z.object({ objectId: z.string(), index: z.number().int().min(0).max(9) });

export type MediaKind = "photo" | "voice";
export interface UploadResponse {
  key: string;
}

/**
 * Request headers. A browser sends its client id (src/live/client-id.ts) on
 * GET, unlock and redeem so a gift with an openLimit knows which places it
 * holds; the sender sends the owner key instead.
 */
export const GIFT_HEADERS = {
  clientId: "X-Tear-Here-Client",
  /** `Bearer <ownerKey>`. */
  authorization: "Authorization",
  /** A sender's code (POST /api/senders), for the list of gifts they have sent. */
  sender: "X-Tear-Here-Sender",
} as const;

/** Why a DELETE was refused. A gift that does not exist (or no longer does) answers 204. */
export interface DeleteGiftRefusal {
  error: "unauthorized" | "wrong_key" | "too_many_tries";
}

/* ---------- Senders: a code that brings back the list of gifts sent ---------- */

export const SENDER_LIMITS = {
  /** Gifts in one sender's list, and in one PUT. */
  gifts: 200,
  /** A sender's list is kept this long after it was last saved to: as long as a gift. */
  keepDays: GIFT_LIMITS.keepDays,
} as const;

/** One gift in a sender's list. `to` and `createdAt` are taken from the stored gift. */
export const SenderGift = z.object({
  id: z.string().max(20),
  to: z.string().max(100),
  createdAt: z.number(),
  ownerKey: z.string().max(200),
});
export type SenderGift = z.infer<typeof SenderGift>;

/** POST /api/senders -> 201. Four lowercase words joined by hyphens, e.g. "amber-otter-maple-seven". */
export interface CreateSenderResponse {
  code: string;
}

/** PUT /api/senders/gifts, with the code in X-Tear-Here-Sender. */
export const SaveSenderGiftsRequest = z.object({ gifts: z.array(SenderGift).max(SENDER_LIMITS.gifts) });
export type SaveSenderGiftsRequest = z.infer<typeof SaveSenderGiftsRequest>;

/** How many gifts the sender's list holds after the merge. */
export interface SaveSenderGiftsResponse {
  count: number;
}

/** GET /api/senders/gifts: the list, without gifts that no longer exist. */
export interface SenderGiftsResponse {
  gifts: SenderGift[];
}

/** unknown_code: 401, for a code that is unknown, expired or malformed alike. */
export interface SenderRefusal {
  error: "unknown_code" | "too_many_tries" | "rate_limited";
}

export const SENDER_API = {
  /** POST to make a code; DELETE (with the header) to forget it. */
  senders: "/api/senders",
  /** GET or PUT, with the header. */
  gifts: "/api/senders/gifts",
} as const;


export const GIFT_API = {
  generate: "/api/gifts/generate",
  reroll: "/api/gifts/reroll",
  gifts: "/api/gifts",
  gift: (id: string) => `/api/gifts/${id}`,
  unlock: (id: string) => `/api/gifts/${id}/unlock`,
  redeem: (id: string) => `/api/gifts/${id}/redeem`,
  /** POST raw bytes with a Content-Type; `?kind=photo` or `?kind=voice`. */
  uploads: "/api/gifts/uploads",
  media: (key: string) => `/api/gifts/media/${key}`,
} as const;
