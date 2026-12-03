/**
 * Saved gifts and what the recipient does with them. The server is what
 * enforces the time lock, the open limit, the ticket locks, redemptions and
 * deletion; the browser only ever sees the public part of a gift.
 *
 *   POST   /             SaveGiftRequest -> 201 { id, ownerKey }
 *   GET    /:id          -> 200 LoadGiftResponse (with state) | 200 LockedGiftResponse
 *                           | 200 LimitReachedGiftResponse | 404
 *   POST   /:id/unlock   UnlockRequest   -> 200 UnlockResponse | 403/404/423/429 UnlockRefusal
 *   POST   /:id/redeem   RedeemRequest   -> 200 GiftState | 403/404/423
 *   DELETE /:id          Authorization: Bearer <ownerKey> -> 204 | 401/403/429 DeleteGiftRefusal
 *
 * Headers: `X-Tear-Here-Client: <clientId>` on GET, unlock and redeem (a
 * gift with an openLimit knows its places by it); `Authorization: Bearer
 * <ownerKey>` from the sender's own browser.
 */
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  GIFT_HEADERS,
  RedeemRequest,
  SaveGiftRequest,
  UnlockRequest,
  type DeleteGiftRefusal,
  type Gift,
  type GiftState,
  type LimitReachedGiftResponse,
  type LoadGiftResponse,
  type LockedGiftResponse,
  type MediaKind,
  type SaveGiftResponse,
  type UnlockRefusal,
  type UnlockResponse,
} from "../../../shared/gift.ts";
import type { GiftsContext } from "./context.ts";
import { json, MAX_BODY_BYTES, NO_STORE, readBody, retryAfter } from "./http.ts";
import { WindowLimiter } from "./limits.ts";
import {
  answerMatches,
  hashOwnerKey,
  missingAnswers,
  newOwnerKey,
  normaliseAnswer,
  OWNER_KEY_PATTERN,
  ownerKeyMatches,
  placeHash,
  sealGift,
} from "./secrets.ts";
import { openAtMs, type GiftRecord } from "./store.ts";

const DAY = 86_400_000;
/** The furthest ahead a gift may be time-locked. */
export const MAX_OPEN_AHEAD_MS = 366 * DAY;

/** A browser's client id as the browser library makes it (src/live/client-id.ts). */
export const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export interface RateSpec {
  limit: number;
  windowMs: number;
}

export interface GiftRouteOptions {
  /** Wrong answers per gift and IP. */
  triesPerVisitor: RateSpec;
  /** Wrong answers per gift, from anyone. */
  triesPerGift: RateSpec;
  /** Wrong owner keys on DELETE per IP. */
  deleteTriesPerVisitor: RateSpec;
}

/** The media a gift refers to, with the kind each must be. */
export function mediaIn(gift: Gift): Array<{ key: string; kind: MediaKind; path: string }> {
  const wanted: Array<{ key: string; kind: MediaKind; path: string }> = [];
  gift.objects.forEach((object, i) => {
    if (object.type === "photos") {
      object.photos.forEach((p, j) => wanted.push({ key: p.key, kind: "photo", path: `gift.objects.${i}.photos.${j}.key` }));
    }
    if (object.type === "voice") wanted.push({ key: object.key, kind: "voice", path: `gift.objects.${i}.key` });
  });
  return wanted;
}

export function isTimeLocked(gift: Gift, now: number): boolean {
  const open = openAtMs(gift);
  return open !== null && open > now;
}

function refuse(c: Context, status: 403 | 404 | 423 | 429, refusal: UnlockRefusal, headers?: Record<string, string>) {
  return json(c, refusal, status, headers);
}

/** The bearer key in the Authorization header, when it is well formed. */
export function bearerKey(c: Context): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(c.req.header(GIFT_HEADERS.authorization) ?? "");
  const key = m?.[1];
  return key && OWNER_KEY_PATTERN.test(key) ? key : null;
}

/** The browser's client id header, when it is well formed. */
export function clientIdOf(c: Context): string | null {
  const id = c.req.header(GIFT_HEADERS.clientId)?.trim() ?? "";
  return CLIENT_ID_PATTERN.test(id) ? id : null;
}

/** Whether the request carries this gift's owner key. Gifts saved before keys existed have none. */
function isOwner(c: Context, record: GiftRecord): boolean {
  const key = bearerKey(c);
  return key !== null && record.owner !== null && ownerKeyMatches(key, record.owner);
}

function holdsPlace(record: GiftRecord, clientId: string | null): boolean {
  return clientId !== null && record.places.hashes.includes(placeHash(record.places.salt, clientId));
}

export function registerGiftRoutes(app: Hono, ctx: GiftsContext, options: GiftRouteOptions): void {
  // In memory: these reset whenever the server restarts.
  const visitorTries = new WindowLimiter(options.triesPerVisitor.limit, options.triesPerVisitor.windowMs);
  const giftTries = new WindowLimiter(options.triesPerGift.limit, options.triesPerGift.windowMs);
  const deleteTries = new WindowLimiter(options.deleteTriesPerVisitor.limit, options.deleteTriesPerVisitor.windowMs);
  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => json(c, { error: "too_large" }, 413) });

  /**
   * The gift a recipient may act on (unlock, redeem), or a refusal: missing,
   * still time-locked, or limited to places this browser does not hold.
   */
  const openGift = async (c: Context): Promise<GiftRecord | Response> => {
    const record = await ctx.store.load(c.req.param("id") ?? "");
    if (!record) return refuse(c, 404, { error: "not_found" });
    if (isTimeLocked(record.gift, ctx.now())) return refuse(c, 423, { error: "locked" });
    if (record.gift.openLimit !== undefined && !isOwner(c, record) && !holdsPlace(record, clientIdOf(c))) {
      return refuse(c, 403, { error: "limit_reached" });
    }
    return record;
  };

  /**
   * Gives this browser a place in a limited gift if it has none and one is
   * free. Safe against two browsers racing for the last place: the stored
   * record is re-read and the count checked again before writing.
   */
  const takePlace = async (record: GiftRecord, clientId: string): Promise<GiftRecord | null> => {
    if (holdsPlace(record, clientId)) return record;
    const limit = record.gift.openLimit ?? 0;
    if (record.places.hashes.length >= limit) return null;
    const result = await ctx.store.update(record.id, (r) => {
      const hash = placeHash(r.places.salt, clientId);
      if (r.places.hashes.includes(hash) || r.places.hashes.length >= limit) return null;
      return { ...r, places: { ...r.places, hashes: [...r.places.hashes, hash] } };
    });
    return result && holdsPlace(result.record, clientId) ? result.record : null;
  };

  app.post("/", limitBody, async (c) => {
    const body = await readBody(c, SaveGiftRequest);
    if (!body.ok) return body.response;
    const { gift, answers = {} } = body.data;

    const issues: Array<{ path: string; code: string }> = [];
    const open = openAtMs(gift);
    if (open !== null && open > ctx.now() + MAX_OPEN_AHEAD_MS) issues.push({ path: "gift.openAt", code: "too_far" });
    for (const id of missingAnswers(gift, answers)) issues.push({ path: `answers.${id}`, code: "missing_answer" });
    if (issues.length > 0) return json(c, { error: "bad_request", issues }, 400);

    const media = mediaIn(gift);
    const problems = await ctx.media.check(media);
    if (problems.size > 0) {
      const mediaIssues = media.filter((m) => problems.has(m.key)).map((m) => ({ path: m.path, code: problems.get(m.key) ?? "missing" }));
      return json(c, { error: "bad_media", issues: mediaIssues }, 400);
    }

    const sealed = sealGift(gift, answers);
    // The sender's key goes back once, in this response; only its hash is kept.
    const ownerKey = newOwnerKey();
    const record = await ctx.store.create(sealed.gift, sealed.secret, hashOwnerKey(ownerKey));
    // Photos and voice notes now live as long as the gift.
    await ctx.media.claim(media.map((m) => m.key), record.id, record.expiresAt);
    const response: SaveGiftResponse = { id: record.id, ownerKey };
    return json(c, response, 201);
  });

  app.post("/:id/unlock", limitBody, async (c) => {
    const body = await readBody(c, UnlockRequest);
    if (!body.ok) return body.response;
    const found = await openGift(c);
    if (found instanceof Response) return found;
    const id = found.id;
    const ticket = found.gift.objects.find((o) => o.type === "ticket" && o.id === body.data.objectId);
    if (!ticket || ticket.type !== "ticket") return refuse(c, 404, { error: "not_found" });
    const secret = found.secret.tickets[ticket.id] ?? { code: "", url: "" };

    if (ticket.lock?.kind === "question") {
      // A question lock is only saved with an answer; without one, nothing is handed over.
      if (!secret.answer) return refuse(c, 404, { error: "not_found" });
      const answer = body.data.answer ?? "";
      if (normaliseAnswer(answer) === "") {
        return json(c, { error: "bad_request", issues: [{ path: "answer", code: "required" }] }, 400);
      }
      const now = ctx.now();
      const visitor = `${id}|${ctx.clientIp(c.req.raw)}`;
      const wait = Math.max(visitorTries.waitFor(visitor, now), giftTries.waitFor(id, now));
      if (wait > 0) return refuse(c, 429, { error: "too_many_tries" }, retryAfter(wait));
      if (!answerMatches(answer, secret.answer)) {
        visitorTries.take(visitor, now);
        giftTries.take(id, now);
        const triesLeft = Math.min(visitorTries.remaining(visitor, now), giftTries.remaining(id, now));
        return refuse(c, 403, { error: "wrong_answer", triesLeft });
      }
    }

    const result = await ctx.store.update(id, (record) =>
      record.state.unlocked.includes(ticket.id)
        ? null
        : { ...record, state: { ...record.state, unlocked: [...record.state.unlocked, ticket.id] } },
    );
    if (!result) return refuse(c, 404, { error: "not_found" });
    if (result.changed) await ctx.emit(id, { k: "unlock", objectId: ticket.id });
    const response: UnlockResponse = { code: secret.code, url: secret.url };
    return json(c, response);
  });

  app.post("/:id/redeem", limitBody, async (c) => {
    const body = await readBody(c, RedeemRequest);
    if (!body.ok) return body.response;
    const found = await openGift(c);
    if (found instanceof Response) return found;
    const { objectId, index } = body.data;
    const coupons = found.gift.objects.find((o) => o.type === "coupons" && o.id === objectId);
    if (!coupons || coupons.type !== "coupons" || index >= coupons.promises.length) {
      return json(c, { error: "not_found" }, 404);
    }
    const result = await ctx.store.update(found.id, (record) => {
      const done = record.state.redeemed[objectId] ?? [];
      if (done.includes(index)) return null;
      const redeemed = { ...record.state.redeemed, [objectId]: [...done, index].sort((a, b) => a - b) };
      return { ...record, state: { ...record.state, redeemed } };
    });
    if (!result) return json(c, { error: "not_found" }, 404);
    if (result.changed) await ctx.emit(found.id, { k: "redeem", objectId, index });
    const state: GiftState = result.record.state;
    return json(c, state);
  });

  app.get("/:id", async (c) => {
    let record = await ctx.store.load(c.req.param("id"));
    if (!record) return json(c, { error: "not_found" }, 404);
    const { gift } = record;
    // The sender's own browser always sees the whole gift and never takes a place.
    const owner = isOwner(c, record);

    if (!owner && isTimeLocked(gift, ctx.now())) {
      // Enough to show the wrapped parcel and its tag; nothing from inside. Takes no place.
      const locked: LockedGiftResponse = {
        id: record.id,
        locked: true,
        openAt: gift.openAt ?? "",
        to: gift.to,
        from: gift.from,
        wrapping: gift.wrapping,
      };
      return json(c, locked);
    }

    if (!owner && gift.openLimit !== undefined) {
      const clientId = clientIdOf(c);
      const placed = clientId ? await takePlace(record, clientId) : null;
      if (!placed) {
        const full: LimitReachedGiftResponse = {
          id: record.id,
          limitReached: true,
          openLimit: gift.openLimit,
          to: gift.to,
          from: gift.from,
          wrapping: gift.wrapping,
        };
        return json(c, full);
      }
      record = placed;
    }

    const response: LoadGiftResponse = { id: record.id, gift: record.gift, createdAt: record.createdAt, state: record.state };
    return json(c, response);
  });

  app.delete("/:id", async (c) => {
    const key = bearerKey(c);
    if (!key) {
      const refusal: DeleteGiftRefusal = { error: "unauthorized" };
      return json(c, refusal, 401, { "WWW-Authenticate": "Bearer" });
    }
    const now = ctx.now();
    const visitor = ctx.clientIp(c.req.raw);
    const wait = deleteTries.waitFor(visitor, now);
    if (wait > 0) {
      const refusal: DeleteGiftRefusal = { error: "too_many_tries" };
      return json(c, refusal, 429, retryAfter(wait));
    }
    const record = await ctx.store.load(c.req.param("id"));
    // Gone already (or never there): deleting again is not an error.
    if (!record) return c.body(null, 204, NO_STORE);
    if (record.owner === null || !ownerKeyMatches(key, record.owner)) {
      deleteTries.take(visitor, now);
      const refusal: DeleteGiftRefusal = { error: "wrong_key" };
      return json(c, refusal, 403);
    }
    // Files and the room first, the record last: if anything fails, the
    // sender can simply delete again, and the gift still answers until then.
    await ctx.media.release(mediaIn(record.gift).map((m) => m.key), record.id);
    await ctx.forgetRoom(record.id);
    await ctx.store.remove(record.id);
    return c.body(null, 204, NO_STORE);
  });
}
