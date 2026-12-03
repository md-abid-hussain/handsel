import type { PaperStyle } from "./contract";

/** Spot inks of the house palette. */
export const INK = {
  cream: "#F5EBDD",
  cranberry: "#C5283D",
  marigold: "#EFA72B",
  navy: "#1C2A4A",
  blush: "#F3A9B6",
  spruce: "#1F5A4E",
} as const;

/**
 * The wrapping papers. Ink order matters: each pattern gives its motifs
 * roles by ink index (see pattern-layout.ts).
 */
export const PAPERS: readonly PaperStyle[] = Object.freeze([
  {
    id: "confetti",
    name: "Confetti",
    seed: 0x1c0f3771,
    pattern: "confetti",
    base: INK.cream,
    inks: [INK.cranberry, INK.marigold, INK.navy, INK.blush],
  },
  {
    id: "stripes",
    name: "Candy stripes",
    seed: 0x5751e3a5,
    pattern: "stripes",
    base: INK.cranberry,
    inks: [INK.cream, INK.blush],
  },
  {
    id: "stars",
    name: "Night stars",
    seed: 0x057a2591,
    pattern: "stars",
    base: INK.navy,
    inks: [INK.marigold, INK.cream, INK.blush],
  },
  {
    id: "dots",
    name: "Spots",
    seed: 0x0d075eed,
    pattern: "dots",
    base: INK.marigold,
    inks: [INK.cranberry, INK.cream, INK.navy],
  },
  {
    id: "boughs",
    name: "Boughs",
    seed: 0x0b0e6417,
    pattern: "boughs",
    base: INK.spruce,
    inks: [INK.cream, INK.cranberry, INK.marigold],
  },
] satisfies PaperStyle[]);
