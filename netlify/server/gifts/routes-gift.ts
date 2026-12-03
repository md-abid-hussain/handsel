/**
 * Saved gifts and what the recipient does with them. The server is what
 * enforces the time lock, the ticket locks and redemptions; the browser only
 * ever sees the public part of a gift.
 *
 *   POST /             SaveGiftRequest -> 201 { id }
 *   GET  /:id          -> 200 LoadGiftResponse (with state) | 200 LockedGiftResponse | 404
 *   POST /:id/unlock   UnlockRequest   -> 200 UnlockResponse | 403/404/423/429 UnlockRefusal
 *   POST /:id/redeem   RedeemRequest   -> 200 GiftState | 404/423
 */
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  RedeemRequest,
  SaveGiftRequest,
  UnlockRequest,
  type Gift,
  type GiftState,
  type LoadGiftResponse,
  type LockedGiftResponse,
  type MediaKind,
  type SaveGiftResponse,
  type UnlockRefusal,
  type UnlockResponse,
} from "../../../shared/gift.ts";
import type { GiftsContext } from "./context.ts";
import { json, MAX_BODY_BYTES, readBody, retryAfter } from "./http.ts";
import { WindowLimiter } from "./limits.ts";
import { answerMatches, missingAnswers, normaliseAnswer, sealGift } from "./secrets.ts";
import { openAtMs, type GiftRecord } from "./store.ts";

const DAY = 86_400_000;
/** The furthest ahead a gift may be time-locked. */
export const MAX_OPEN_AHEAD_MS = 366 * DAY;

export interface GiftRouteOptions {
  /** Wrong answers per gift and IP. */
  triesPerVisitor: { limit: number; windowMs: number };
  /** Wrong answers per gift, from anyone. */
  triesPerGift: { limit: number; windowMs: number };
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

export function registerGiftRoutes(app: Hono, ctx: GiftsContext, options: GiftRouteOptions): void {
  // In memory: these reset whenever the server restarts.
  const visitorTries = new WindowLimiter(options.triesPerVisitor.limit, options.triesPerVisitor.windowMs);
  const giftTries = new WindowLimiter(options.triesPerGift.limit, options.triesPerGift.windowMs);
  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => json(c, { error: "too_large" }, 413) });

  /** The gift, or a refusal response when it is missing or still time-locked. */
  const openGift = async (c: Context): Promise<GiftRecord | Response> => {
    const record = await ctx.store.load(c.req.param("id") ?? "");
    if (!record) return refuse(c, 404, { error: "not_found" });
    if (isTimeLocked(record.gift, ctx.now())) return refuse(c, 423, { error: "locked" });
    return record;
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
    const record = await ctx.store.create(sealed.gift, sealed.secret);
    // Photos and voice notes now live as long as the gift.
    await ctx.media.claim(media.map((m) => m.key), record.id, record.expiresAt);
    const response: SaveGiftResponse = { id: record.id };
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
    const record = await ctx.store.load(c.req.param("id"));
    if (!record) return json(c, { error: "not_found" }, 404);
    const { gift } = record;
    if (isTimeLocked(gift, ctx.now())) {
      // Enough to show the wrapped parcel and its tag; nothing from inside.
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
    const response: LoadGiftResponse = { id: record.id, gift, createdAt: record.createdAt, state: record.state };
    return json(c, response);
  });
}
