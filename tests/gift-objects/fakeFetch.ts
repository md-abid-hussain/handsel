/** A fetch that answers from a script, and records what it was asked. */
import type { FetchLike } from "../../src/gift/objects/logic/server";

export type Reply = { status: number; body?: unknown; headers?: Record<string, string> } | "offline";

export interface FakeFetch {
  fetch: FetchLike;
  calls: Array<{ url: string; method: string; body: unknown }>;
  /** Replies still to give, in order. */
  replies: Reply[];
}

export function fakeFetch(...replies: Reply[]): FakeFetch {
  const fake: FakeFetch = {
    calls: [],
    replies: [...replies],
    fetch: async (url, init) => {
      fake.calls.push({
        url,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
      });
      const reply = fake.replies.shift();
      if (reply === undefined) throw new Error(`fake fetch: no reply left for ${url}`);
      if (reply === "offline") throw new TypeError("Failed to fetch");
      const body = reply.body === undefined ? null : typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
      return new Response(body, { status: reply.status, headers: { "Content-Type": "application/json", ...reply.headers } });
    },
  };
  return fake;
}
