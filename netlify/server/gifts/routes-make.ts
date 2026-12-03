/**
 * Making a gift with the model, streamed as server-sent events.
 *
 *   POST /generate  GenerateRequest -> text/event-stream of GenerateEvent
 *   POST /reroll    RerollRequest   -> text/event-stream of GenerateEvent
 *
 * Errors before a stream starts are JSON with a non-2xx status. Once a stream
 * starts (status 200), failures arrive as its closing `error` event, rate
 * limits included.
 */
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { GenerateRequest, RerollRequest, type GenerateEvent } from "../../../shared/gift.ts";
import type { GiftsContext } from "./context.ts";
import { json, MAX_BODY_BYTES, readBody, retryAfter } from "./http.ts";
import { BriefCache, rerollProblem, runGenerate, runReroll, type JobSettings } from "./job.ts";
import { DailyCap, describeWait, WindowLimiter } from "./limits.ts";
import type { ModelClient } from "./model.ts";
import type { Brief } from "./prompts.ts";
import { sseResponse, type StreamJob } from "./sse.ts";

export interface MakeRouteOptions {
  /** The model client and name, resolved on first use. */
  model: () => { client: ModelClient | null; model: string };
  dailyCap: number;
  generateLimit: { limit: number; windowMs: number };
  rerollLimit: { limit: number; windowMs: number };
  budgetMs: number;
  callTimeoutMs: number;
  keepAliveMs?: number;
  pauseMs: number;
  deltaPauseMs: number;
  newObjectId: () => string;
  /** Development only: sees each job's brief. */
  onBrief?: (brief: Brief | null) => void;
}

export function registerMakeRoutes(app: Hono, ctx: GiftsContext, options: MakeRouteOptions): void {
  // In memory: these reset whenever the server restarts (see limits.ts).
  const generateLimiter = new WindowLimiter(options.generateLimit.limit, options.generateLimit.windowMs);
  const rerollLimiter = new WindowLimiter(options.rerollLimit.limit, options.rerollLimit.windowMs);
  const dailyCap = new DailyCap(options.dailyCap);
  const briefs = new BriefCache();
  const limitBody = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => json(c, { error: "too_large" }, 413) });

  /** Settings for one job; the daily cap decides whether it may use the model. */
  const jobSettings = (): JobSettings => {
    const { client, model } = options.model();
    const allowed = client !== null && dailyCap.take(ctx.now());
    return {
      client: allowed ? client : null,
      model,
      budgetMs: options.budgetMs,
      callTimeoutMs: options.callTimeoutMs,
      pauseMs: options.pauseMs,
      deltaPauseMs: options.deltaPauseMs,
      newObjectId: options.newObjectId,
      briefs,
      onBrief: options.onBrief,
    };
  };

  const stream = (c: Context, job: StreamJob, headers?: Record<string, string>) =>
    sseResponse(job, { signal: c.req.raw.signal, keepAliveMs: options.keepAliveMs, headers });

  const rateLimited = (c: Context, retryAfterMs: number, what: string) => {
    const event: GenerateEvent = {
      type: "error",
      code: "rate_limited",
      message: `You've made a lot of ${what} in a short time. Please try again ${describeWait(retryAfterMs)}.`,
    };
    return stream(c, async (sink) => sink.send(event), retryAfter(retryAfterMs));
  };

  app.post("/generate", limitBody, async (c) => {
    const body = await readBody(c, GenerateRequest);
    if (!body.ok) return body.response;
    const limit = generateLimiter.take(ctx.clientIp(c.req.raw), ctx.now());
    if (!limit.ok) return rateLimited(c, limit.retryAfterMs, "gifts");
    const settings = jobSettings();
    return stream(c, (sink, signal) => runGenerate(body.data, settings, sink, signal));
  });

  app.post("/reroll", limitBody, async (c) => {
    const body = await readBody(c, RerollRequest);
    if (!body.ok) return body.response;
    const problem = rerollProblem(body.data);
    if (problem) return json(c, { error: "bad_request", issues: [{ path: "target", code: problem }] }, 400);
    const limit = rerollLimiter.take(ctx.clientIp(c.req.raw), ctx.now());
    if (!limit.ok) return rateLimited(c, limit.retryAfterMs, "changes");
    const settings = jobSettings();
    return stream(c, (sink, signal) => runReroll(body.data, settings, sink, signal));
  });
}
