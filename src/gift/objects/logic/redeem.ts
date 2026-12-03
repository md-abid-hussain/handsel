/**
 * Redeeming coupons on a saved gift. A torn-off coupon shows as redeemed at
 * once; the server is asked, and if it cannot be reached the coupon goes
 * back and a message says why. What the server says is redeemed stays
 * redeemed, from any device. Pure apart from the fetch.
 */
import { type AskerHeaders, type FetchLike, type RedeemResult, requestRedeem } from "./server";

export interface RedeemView {
  /** Confirmed by the server, or waiting for it: shown stamped. */
  redeemed: readonly number[];
  /** Asked for, not yet confirmed. */
  pending: readonly number[];
  /** The last redemption that failed and was put back, until the next try. */
  failed: { index: number; reason: Exclude<RedeemResult, { ok: true }>["reason"] } | null;
}

export interface Redeemer {
  get(): RedeemView;
  subscribe(listener: () => void): () => void;
  /** Resolves true once the server has it, false when it was rolled back. */
  redeem(index: number): Promise<boolean>;
  /** Takes in a newer list from the server (say, redeemed on another device). Never un-redeems. */
  sync(confirmed: readonly number[]): void;
}

export interface RedeemerOptions {
  fetch: FetchLike;
  giftId: string;
  objectId: string;
  /** What the gift's state said when the page loaded. */
  confirmed: readonly number[];
  /** Who is asking, looked up for each request (see AskerHeaders). */
  asker?: () => AskerHeaders;
  /** Called once per coupon, when the server confirms it. */
  onConfirmed?: (index: number) => void;
}

const union = (a: readonly number[], b: readonly number[]) => [...new Set([...a, ...b])].sort((x, y) => x - y);

export function createRedeemer({ fetch, giftId, objectId, confirmed: initial, asker, onConfirmed }: RedeemerOptions): Redeemer {
  let confirmed = union(initial, []);
  let pending: number[] = [];
  let failed: RedeemView["failed"] = null;
  let view: RedeemView = { redeemed: confirmed, pending, failed };
  const listeners = new Set<() => void>();

  const publish = () => {
    view = { redeemed: union(confirmed, pending), pending, failed };
    for (const l of listeners) l();
  };

  async function redeem(index: number): Promise<boolean> {
    if (confirmed.includes(index)) return true;
    if (pending.includes(index)) return false;
    pending = [...pending, index];
    failed = null;
    publish();
    const result = await requestRedeem(fetch, giftId, objectId, index, asker?.());
    pending = pending.filter((i) => i !== index);
    if (result.ok) {
      confirmed = union(confirmed, result.state.redeemed[objectId] ?? []);
      // The server answered with its whole state; make sure this one is in, even from an odd answer.
      if (!confirmed.includes(index)) confirmed = union(confirmed, [index]);
      publish();
      onConfirmed?.(index);
      return true;
    }
    failed = { index, reason: result.reason };
    publish();
    return false;
  }

  return {
    get: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    redeem,
    sync(list) {
      const next = union(confirmed, list);
      if (next.length === confirmed.length) return;
      confirmed = next;
      publish();
    },
  };
}
