/**
 * The only file that talks to the Anthropic API. The job sees a narrow
 * `ModelClient` (the slice of the SDK client it uses), so tests pass a fake
 * and never reach the network.
 */
import Anthropic from "@anthropic-ai/sdk";
import { SYSTEM_PROMPT } from "./prompts.ts";

export interface ModelCallOptions {
  signal?: AbortSignal;
}

export interface ModelStream extends AsyncIterable<Anthropic.MessageStreamEvent> {
  finalMessage(): Promise<Anthropic.Message>;
}

/** The parts of the Anthropic SDK client the gift job uses. */
export interface ModelClient {
  messages: {
    create(params: Anthropic.MessageCreateParamsNonStreaming, options?: ModelCallOptions): PromiseLike<Anthropic.Message>;
    stream(params: Anthropic.MessageStreamParams, options?: ModelCallOptions): ModelStream;
  };
}

export const DEFAULT_MODEL = "claude-haiku-5-5";

/**
 * A client for the giver-facing key only. The key and base URL are passed
 * explicitly so that any ANTHROPIC_API_KEY / ANTHROPIC_AUTH_TOKEN /
 * ANTHROPIC_BASE_URL the platform injects (Netlify's AI Gateway, which would
 * spend Netlify credits) is never read: with a credential passed in code the
 * SDK does not look at the environment for another one.
 */
export function createAnthropicClient(apiKey: string): ModelClient {
  return new Anthropic({
    apiKey,
    baseURL: "https://api.anthropic.com",
    // One quick SDK retry for dropped connections; the job retries a failed step once more itself.
    maxRetries: 1,
    timeout: 45_000,
  });
}

/** Reads the key and model from the environment. Never logs the key. */
export function clientFromEnv(env: NodeJS.ProcessEnv = process.env): { client: ModelClient | null; model: string } {
  const key = env.TEAR_HERE_ANTHROPIC_KEY?.trim();
  const model = env.TEAR_HERE_MODEL?.trim() || DEFAULT_MODEL;
  return { client: key ? createAnthropicClient(key) : null, model };
}

export type Effort = "low" | "medium" | "high";

/**
 * How hard the model thinks, per part. Reading the description and writing
 * the letter and coupons are where care pays off (stating only what the giver
 * wrote, in their tone), so they think more; the tune is mechanical. Thinking
 * counts toward max_tokens, hence the room left below.
 */
export const STEP_EFFORT = {
  brief: "high",
  wrapping: "high",
  letter: "high",
  coupons: "high",
  tune: "low",
} as const satisfies Record<string, Effort>;

const MAX_TOKENS = { json: 12_000, text: 12_000 } as const;

/** Shared request fields. */
function baseParams(model: string, prompt: string, maxTokens: number) {
  return {
    model,
    max_tokens: maxTokens,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user" as const, content: prompt }],
  };
}

export type CallResult<T> = { kind: "ok"; value: T } | { kind: "refused" } | { kind: "invalid"; reason: string };

/** Asks for JSON matching `schema` (structured outputs) and parses it. Validation is the caller's job. */
export async function callJson(
  client: ModelClient,
  model: string,
  prompt: string,
  schema: Record<string, unknown>,
  signal: AbortSignal,
  effort: Effort = "low",
): Promise<CallResult<unknown>> {
  const message = await client.messages.create(
    {
      ...baseParams(model, prompt, MAX_TOKENS.json),
      output_config: { effort, format: { type: "json_schema", schema } },
    },
    { signal },
  );
  if (message.stop_reason === "refusal") return { kind: "refused" };
  if (message.stop_reason === "max_tokens") return { kind: "invalid", reason: "truncated" };
  const text = message.content.find((block): block is Anthropic.TextBlock => block.type === "text")?.text;
  if (!text) return { kind: "invalid", reason: "no text" };
  try {
    return { kind: "ok", value: JSON.parse(text) as unknown };
  } catch {
    return { kind: "invalid", reason: "not json" };
  }
}

/**
 * Streams plain text, calling `onText` with each piece as it arrives.
 * `onText` returns false to stop early (the call is then aborted).
 */
export async function streamText(
  client: ModelClient,
  model: string,
  prompt: string,
  signal: AbortSignal,
  onText: (text: string) => boolean,
  effort: Effort = "low",
): Promise<CallResult<null>> {
  const stop = new AbortController();
  const stream = client.messages.stream(
    { ...baseParams(model, prompt, MAX_TOKENS.text), output_config: { effort } },
    { signal: AbortSignal.any([signal, stop.signal]) },
  );
  // Ask for the final message up front: an aborted stream with nothing
  // awaiting it would surface as an unhandled rejection and could take the
  // whole server process down.
  const final = stream.finalMessage();
  final.catch(() => {});
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
      if (!onText(event.delta.text)) {
        stop.abort();
        return { kind: "ok", value: null };
      }
    }
  }
  const message = await final;
  if (message.stop_reason === "refusal") return { kind: "refused" };
  return { kind: "ok", value: null };
}

/**
 * How the job should react to an error from a model call:
 * - `fatal`: the key, model or account cannot work right now (401, 403, 404,
 *   429); use templates for the rest of this request.
 * - `skip`: this request was rejected as sent (400, 413, 422); retrying the
 *   same thing will not help, so use the template for this step.
 * - `retry`: worth one more try (timeouts, dropped connections, 5xx, overload).
 */
export type ErrorAction = "fatal" | "skip" | "retry";

export function classifyError(error: unknown): ErrorAction {
  if (error instanceof Anthropic.APIUserAbortError) return "retry";
  if (error instanceof Anthropic.APIConnectionError) return "retry";
  if (error instanceof Anthropic.APIError) {
    const status = error.status ?? 0;
    if (status === 401 || status === 403 || status === 404 || status === 429) return "fatal";
    if (status >= 400 && status < 500 && status !== 408 && status !== 409) return "skip";
    return "retry";
  }
  return "retry";
}

/** A short, safe description of an error for logs: never the message body, which may echo input. */
export function errorLabel(error: unknown): string {
  if (error instanceof Anthropic.APIError) return `${error.name}${error.status ? ` ${error.status}` : ""}`;
  if (error instanceof Error) return error.name;
  return "unknown";
}
