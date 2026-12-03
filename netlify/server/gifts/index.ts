/**
 * Gift routes, mounted by the server at `/api/gifts`:
 *
 *   POST /generate            GenerateRequest -> text/event-stream of GenerateEvent
 *   POST /reroll              RerollRequest   -> text/event-stream of GenerateEvent
 *   POST /uploads?kind=...    raw photo or voice note -> 201 { key }
 *   GET  /media/:key          the uploaded bytes
 *   POST /                    SaveGiftRequest -> 201 { id, ownerKey }
 *   GET  /:id                 LoadGiftResponse | LockedGiftResponse | LimitReachedGiftResponse
 *   POST /:id/unlock          UnlockRequest -> UnlockResponse
 *   POST /:id/redeem          RedeemRequest -> GiftState
 *   DELETE /:id               Authorization: Bearer <ownerKey> -> 204
 *
 * routes-gift.ts lists the request headers and every status.
 *
 * JSON bodies are capped at 64 KB (413); uploads at the per-kind size caps.
 */
import { Hono } from "hono";
import { netlifyBlobs, ResilientBlobs, type BlobsBackend } from "./blobs.ts";
import type { GiftRoomEvent, GiftsContext } from "./context.ts";
import { defaultClientIp, json } from "./http.ts";
import { newObjectId } from "./job.ts";
import { envInt } from "./limits.ts";
import { MediaStore } from "./media.ts";
import { clientFromEnv, DEFAULT_MODEL, type ModelClient } from "./model.ts";
import type { Brief } from "./prompts.ts";
import { registerGiftRoutes } from "./routes-gift.ts";
import { registerMakeRoutes } from "./routes-make.ts";
import { registerMediaRoutes } from "./routes-media.ts";
import { GiftConflictError, GiftStore } from "./store.ts";

export { MemoryBlobs, netlifyBlobs, ResilientBlobs, type BlobsBackend } from "./blobs.ts";
export { GiftStore } from "./store.ts";
export type { GiftRoomEvent } from "./context.ts";
export { defaultClientIp, MAX_BODY_BYTES } from "./http.ts";
export type { ModelClient } from "./model.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface RateSpec {
  limit: number;
  windowMs: number;
}

export interface GiftsAppDeps {
  /**
   * The Anthropic client (or a fake). `null` means templates only. Left out,
   * it is built on first use from TEAR_HERE_ANTHROPIC_KEY.
   */
  client?: ModelClient | null;
  /** Defaults to TEAR_HERE_MODEL, then claude-haiku-5-5. */
  model?: string;
  now?: () => number;
  /** The caller's address, for rate limiting only. */
  clientIp?: (request: Request) => string;
  /** Gift records; defaults to the Blobs store `gifts`, falling back to memory. */
  giftBlobs?: BlobsBackend;
  /** Photos and voice notes; defaults to the Blobs store `gift-media`, falling back to memory. */
  mediaBlobs?: BlobsBackend;
  newGiftId?: () => string;
  newMediaKey?: () => string;
  /**
   * Told when a coupon is redeemed or a ticket unlocked for the first time,
   * so the gift's live room (same id) can log it and tell the giver.
   */
  onRoomEvent?: (roomId: string, event: GiftRoomEvent) => unknown;
  /**
   * Called when a sender deletes a gift: delete its live room and log, and
   * close the room's sockets. Awaited; if it throws, the DELETE fails and can
   * be repeated.
   */
  onGiftDeleted?: (giftId: string) => unknown;

  /** Model-backed jobs per UTC day; defaults to TEAR_HERE_DAILY_CAP, then 300. */
  dailyCap?: number;
  generateLimit?: RateSpec;
  rerollLimit?: RateSpec;
  uploadLimit?: RateSpec;
  uploadDailyCap?: number;
  /** Wrong ticket answers allowed per gift and visitor. */
  triesPerVisitor?: RateSpec;
  /** Wrong ticket answers allowed per gift. */
  triesPerGift?: RateSpec;
  /** Wrong owner keys on DELETE allowed per visitor. */
  deleteTriesPerVisitor?: RateSpec;

  budgetMs?: number;
  callTimeoutMs?: number;
  keepAliveMs?: number;
  pauseMs?: number;
  deltaPauseMs?: number;
  newObjectId?: () => string;
  /** Development only: sees the brief each job reads from the description (try-generate prints it). */
  onBrief?: (brief: Brief | null) => void;
}

export function createGiftsApp(deps: GiftsAppDeps = {}): Hono {
  const now = deps.now ?? Date.now;
  const giftBlobs = deps.giftBlobs ?? new ResilientBlobs({ primary: () => netlifyBlobs("gifts"), label: "gifts" });
  // Media bytes are large: keep few in memory if Blobs is down.
  const mediaBlobs =
    deps.mediaBlobs ?? new ResilientBlobs({ primary: () => netlifyBlobs("gift-media"), label: "gift-media", memoryLimit: 200 });

  const ctx: GiftsContext = {
    now,
    clientIp: deps.clientIp ?? defaultClientIp,
    store: new GiftStore({ backend: giftBlobs, now, newId: deps.newGiftId }),
    media: new MediaStore({ backend: mediaBlobs, now, newKey: deps.newMediaKey }),
    emit: async (roomId, event) => {
      if (!deps.onRoomEvent) return;
      try {
        await deps.onRoomEvent(roomId, event);
      } catch (error) {
        console.warn("[gifts] could not tell the room", error instanceof Error ? error.name : "unknown");
      }
    },
    forgetRoom: async (roomId) => {
      await deps.onGiftDeleted?.(roomId);
    },
  };

  // The key is read on first use, not at import, so it can arrive after the module loads.
  let resolved: { client: ModelClient | null; model: string } | null = null;
  const model = () => {
    if (!resolved) {
      if (deps.client !== undefined) {
        resolved = { client: deps.client, model: deps.model ?? (process.env.TEAR_HERE_MODEL?.trim() || DEFAULT_MODEL) };
      } else {
        const fromEnv = clientFromEnv();
        resolved = { client: fromEnv.client, model: deps.model ?? fromEnv.model };
      }
    }
    return resolved;
  };

  const app = new Hono();

  registerMakeRoutes(app, ctx, {
    model,
    dailyCap: deps.dailyCap ?? envInt(process.env.TEAR_HERE_DAILY_CAP, 300),
    generateLimit: deps.generateLimit ?? { limit: 5, windowMs: 10 * MINUTE },
    rerollLimit: deps.rerollLimit ?? { limit: 12, windowMs: 10 * MINUTE },
    budgetMs: deps.budgetMs ?? 60_000,
    callTimeoutMs: deps.callTimeoutMs ?? 30_000,
    keepAliveMs: deps.keepAliveMs,
    pauseMs: deps.pauseMs ?? 450,
    deltaPauseMs: deps.deltaPauseMs ?? 25,
    newObjectId: deps.newObjectId ?? newObjectId,
    onBrief: deps.onBrief,
  });
  // Before the gift routes, so `/uploads` and `/media/...` are never read as gift ids.
  registerMediaRoutes(app, ctx, {
    uploadLimit: deps.uploadLimit ?? { limit: 20, windowMs: 10 * MINUTE },
    uploadDailyCap: deps.uploadDailyCap ?? 2000,
  });
  registerGiftRoutes(app, ctx, {
    triesPerVisitor: deps.triesPerVisitor ?? { limit: 5, windowMs: 10 * MINUTE },
    triesPerGift: deps.triesPerGift ?? { limit: 40, windowMs: DAY },
    deleteTriesPerVisitor: deps.deleteTriesPerVisitor ?? { limit: 10, windowMs: 10 * MINUTE },
  });

  app.notFound((c) => json(c, { error: "not_found" }, 404));
  app.onError((error, c) => {
    if (error instanceof GiftConflictError) return json(c, { error: "busy" }, 503, { "Retry-After": "1" });
    console.error("[gifts]", error instanceof Error ? error.name : "unknown error");
    return json(c, { error: "internal" }, 500);
  });

  return app;
}
