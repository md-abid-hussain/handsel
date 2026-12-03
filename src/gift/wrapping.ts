import { hashString } from "../../shared/rng";
import { PAPERS } from "../tear";
import type { PaperStyle } from "../tear/contract";

/** A ribbon colour that stands out against each paper. */
const RIBBON: Record<string, string> = {
  confetti: "#C5283D",
  stripes: "#EFA72B",
  stars: "#C5283D",
  dots: "#1C2A4A",
  boughs: "#EFA72B",
};

export interface Wrapping {
  paper: PaperStyle;
  ribbonColor: string;
}

export function wrappingFor(paperId: string): Wrapping {
  const paper = PAPERS.find((p) => p.id === paperId) ?? PAPERS[0];
  if (!paper) throw new Error("No wrapping papers are defined");
  return { paper, ribbonColor: RIBBON[paper.id] ?? "#C5283D" };
}

/**
 * Until gifts carry their own choice of paper, everyone in a room derives the
 * same one from the room id, so opener and watchers always match.
 */
export function wrappingForRoom(roomId: string): Wrapping {
  const index = hashString(roomId) % Math.max(1, PAPERS.length);
  return wrappingFor(PAPERS[index]?.id ?? "confetti");
}
