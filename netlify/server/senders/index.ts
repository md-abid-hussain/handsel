/**
 * Sender codes, mounted at `/api/senders`: a code a sender keeps, which
 * brings back the list of gifts they have sent on another browser.
 *
 *   POST   /        -> 201 { code } | 429 rate_limited
 *   PUT    /gifts   X-Tear-Here-Sender, { gifts } -> 200 { count }
 *   GET    /gifts   X-Tear-Here-Sender -> 200 { gifts }
 *   DELETE /        X-Tear-Here-Sender -> 204
 *
 * A missing, malformed, unknown or expired code answers 401 unknown_code;
 * 10 wrong codes per visitor in 10 minutes answer 429 too_many_tries.
 */
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  GIFT_HEADERS,
  SaveSenderGiftsRequest,
  SENDER_LIMITS,
  type CreateSenderResponse,
  type SaveSenderGiftsResponse,
  type SenderGift,
  type SenderGiftsResponse,
  type SenderRefusal,
} from "../../../shared/gift.ts";
import { netlifyBlobs, ResilientBlobs, type BlobsBackend } from "../gifts/blobs.ts";
import { defaultClientIp, json, MAX_BODY_BYTES, NO_STORE, readBody, retryAfter } from "../gifts/http.ts";
import { WindowLimiter } from "../gifts/limits.ts";
import { OWNER_KEY_PATTERN, ownerKeyMatches } from "../gifts/secrets.ts";
import type { GiftStore } from "../gifts/store.ts";
import { isRoomId } from "../ids.ts";
import { DEFAULT_SCRYPT_COST, deriveCodeKeys, newSenderCode, normaliseSenderCode, type CodeKeys, type ScryptCost } from "./code.ts";
import { SenderConflictError, SenderStore, type OpenedList } from "./store.ts";

const MINUTE = 60_000;

export interface RateSpec {
  limit: number;
  windowMs: number;
}

export interface SendersAppDeps {
  /** The saved gifts: owner keys are checked against them, and gone gifts left out. */
  gifts: GiftStore;
  /** Defaults to the Blobs store `senders`, falling back to memory. */
  backend?: BlobsBackend;
  now?: () => number;
  /** The caller's address, for rate limiting only. */
  clientIp?: (request: Request) => string;
  scryptCost?: ScryptCost;
  /** New codes per visitor. */
  createLimit?: RateSpec;
  /** Wrong codes per visitor. */
  wrongCodeLimit?: RateSpec;
  newCode?: () => string;
}

/** Runs `task` over `items` a few at a time, keeping their order. */
async function mapLimited<T, R>(items: readonly T[], task: (item: T) => Promise<R>, width = 8): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += width) out.push(...(await Promise.all(items.slice(i, i + width).map(task))));
  return out;
}

function newestFirst(a: SenderGift, b: SenderGift): number {
  return b.createdAt - a.createdAt;
}

export function createSendersApp(deps: SendersAppDeps): Hono {
  const now = deps.now ?? Date.now;
  const clientIp = deps.clientIp ?? defaultClientIp;
  const cost = deps.scryptCost ?? DEFAULT_SCRYPT_COST;
  const newCode = deps.newCode ?? newSenderCode;
  const store = new SenderStore({
    backend: deps.backend ?? new ResilientBlobs({ primary: () => netlifyBlobs("senders"), label: "senders" }),
    now,
  });
  // In memory: these reset whenever the server restarts.
  const createSpec = deps.createLimit ?? { limit: 10, windowMs: 60 * MINUTE };
  const wrongSpec = deps.wrongCodeLimit ?? { limit: 10, windowMs: 10 * MINUTE };
  const creates = new WindowLimiter(createSpec.limit, createSpec.windowMs);
  const wrongCodes = new WindowLimiter(wrongSpec.limit, wrongSpec.windowMs);
  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => json(c, { error: "too_large" }, 413) });

  const refuse = (c: Context, status: 401 | 429, error: SenderRefusal["error"], headers?: Record<string, string>) =>
    json(c, { error } satisfies SenderRefusal, status, headers);

  /** The caller's list, or the refusal to send. Wrong codes count against the visitor. */
  const withCode = async (c: Context): Promise<{ keys: CodeKeys; opened: OpenedList } | Response> => {
    const header = c.req.header(GIFT_HEADERS.sender);
    if (!header) return refuse(c, 401, "unknown_code");
    const visitor = clientIp(c.req.raw);
    const wait = wrongCodes.waitFor(visitor, now());
    if (wait > 0) return refuse(c, 429, "too_many_tries", retryAfter(wait));
    const code = normaliseSenderCode(header);
    const keys = code ? await deriveCodeKeys(code, cost) : null;
    const opened = keys ? await store.open(keys) : null;
    if (!keys || !opened) {
      wrongCodes.take(visitor, now());
      return refuse(c, 401, "unknown_code");
    }
    return { keys, opened };
  };

  const app = new Hono();

  app.post("/", async (c) => {
    const limit = creates.take(clientIp(c.req.raw), now());
    if (!limit.ok) return refuse(c, 429, "rate_limited", retryAfter(limit.retryAfterMs));
    // 44 bits: a clash is all but impossible, but a taken id is never overwritten.
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newCode();
      if (await store.create(await deriveCodeKeys(code, cost))) {
        const response: CreateSenderResponse = { code };
        return json(c, response, 201);
      }
    }
    throw new SenderConflictError();
  });

  app.put("/gifts", limitBody, async (c) => {
    const found = await withCode(c);
    if (found instanceof Response) return found;
    const body = await readBody(c, SaveSenderGiftsRequest);
    if (!body.ok) return body.response;

    // Only gifts this sender really owns: the owner key must match the gift's.
    // The same gift offered twice is kept if either key is right.
    const keysById = new Map<string, Set<string>>();
    for (const g of body.data.gifts) {
      if (!isRoomId(g.id) || !OWNER_KEY_PATTERN.test(g.ownerKey)) continue;
      let keys = keysById.get(g.id);
      if (!keys) keysById.set(g.id, (keys = new Set()));
      keys.add(g.ownerKey);
    }
    const checked = await mapLimited([...keysById], async ([id, keys]): Promise<SenderGift | null> => {
      const record = await deps.gifts.load(id);
      if (!record || !record.owner) return null;
      for (const ownerKey of keys) {
        if (ownerKeyMatches(ownerKey, record.owner)) return { id, to: record.gift.to, createdAt: record.createdAt, ownerKey };
      }
      return null;
    });
    const accepted = checked.filter((g): g is SenderGift => g !== null);

    const merged = await store.update(found.keys, (gifts) => {
      const byId = new Map(gifts.map((g) => [g.id, g]));
      for (const g of accepted) byId.set(g.id, g);
      return [...byId.values()].sort(newestFirst).slice(0, SENDER_LIMITS.gifts);
    });
    if (!merged) return refuse(c, 401, "unknown_code");
    const response: SaveSenderGiftsResponse = { count: merged.length };
    return json(c, response);
  });

  app.get("/gifts", async (c) => {
    const found = await withCode(c);
    if (found instanceof Response) return found;
    const listed = found.opened.gifts;
    const exists = await mapLimited(listed, async (g) => (await deps.gifts.load(g.id)) !== null);
    const gone = new Set(listed.filter((_, i) => !exists[i]).map((g) => g.id));
    if (gone.size > 0) {
      // Forget gifts that were deleted or have expired; tidying does not extend the list's life.
      await store.update(found.keys, (gifts) => gifts.filter((g) => !gone.has(g.id)), { renew: false });
    }
    const response: SenderGiftsResponse = { gifts: listed.filter((g) => !gone.has(g.id)).sort(newestFirst) };
    return json(c, response);
  });

  app.delete("/", async (c) => {
    const found = await withCode(c);
    if (found instanceof Response) return found;
    await store.remove(found.keys);
    return c.body(null, 204, NO_STORE);
  });

  app.notFound((c) => json(c, { error: "not_found" }, 404));
  app.onError((error, c) => {
    if (error instanceof SenderConflictError) return json(c, { error: "busy" }, 503, { "Retry-After": "1" });
    console.error("[senders]", error instanceof Error ? error.name : "unknown error");
    return json(c, { error: "internal" }, 500);
  });

  return app;
}
