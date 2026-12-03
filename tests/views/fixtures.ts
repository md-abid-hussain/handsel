import type { Gift } from "../../shared/gift";

export const GIFT: Gift = {
  v: 1,
  to: "Noor",
  from: "Sam",
  wrapping: { paper: "stars", ribbon: "marigold", melody: "lullaby", tune: null, backdrop: "midnight" },
  objects: [
    { type: "letter", id: "letter1", body: "Dear Noor,\n\nThank you.", signoff: "Love, Sam" },
    { type: "coupons", id: "coupons1", title: "Promises", promises: ["One breakfast", "A long walk", "The last slice"] },
    {
      type: "ticket",
      id: "ticket1",
      title: "Two seats at the Tron",
      detail: "",
      code: "",
      url: "",
      when: "Saturday",
      sealed: { code: true, url: false },
    },
  ],
};
