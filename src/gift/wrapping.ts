import { RIBBONS, type Wrapping } from "../../shared/gift";
import { PAPERS } from "../tear";
import type { PaperStyle } from "../tear/contract";

/** What the parcel needs to look like a gift's own wrapping. */
export interface ParcelLook {
  paper: PaperStyle;
  ribbonColor: string;
}

/** The paper and ribbon a gift was wrapped in. Unknown papers fall back to the first. */
export function lookOf(wrapping: Pick<Wrapping, "paper" | "ribbon">): ParcelLook {
  const paper = PAPERS.find((p) => p.id === wrapping.paper) ?? PAPERS[0];
  if (!paper) throw new Error("No wrapping papers are defined");
  return { paper, ribbonColor: RIBBONS[wrapping.ribbon] ?? RIBBONS.cranberry };
}
