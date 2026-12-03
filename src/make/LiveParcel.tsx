/**
 * The wrapped parcel in 3D wherever the make flow shows it: the names step,
 * the wrapping step and the last look. The flat drawn parcel only stands in
 * when the 3D one cannot be drawn.
 *
 * The names reach the tag once the typing pauses, so the scene is changed
 * once per pause rather than on every key.
 */
import { useEffect, useState } from "react";
import type { Wrapping } from "../../shared/gift";
import { ParcelPreview } from "../parcel3d/ParcelPreview";
import { MiniParcel } from "./paper";

/** How long after the last key the tag is written again. */
export const TAG_SETTLE_MS = 250;

/** The value as it was when it last stayed still for `ms`. The first value is used at once. */
export function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    if (Object.is(value, settled)) return;
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, settled, ms]);
  return settled;
}

interface LiveParcelProps {
  wrapping: Pick<Wrapping, "paper" | "ribbon">;
  to: string;
  from: string;
  /** Width of the flat parcel when it stands in. */
  fallbackWidth: string;
}

export function LiveParcel({ wrapping, to, from, fallbackWidth }: LiveParcelProps) {
  const settledTo = useSettled(to, TAG_SETTLE_MS);
  const settledFrom = useSettled(from, TAG_SETTLE_MS);
  return (
    <ParcelPreview
      wrapping={wrapping}
      to={settledTo}
      from={settledFrom}
      fallback={<MiniParcel wrapping={wrapping} to={to} from={from} width={fallbackWidth} />}
    />
  );
}
