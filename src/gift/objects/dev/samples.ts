/** Sample gifts for the objects' demo page. Dev only. */
import type { Gift } from "../../../../shared/gift";

export const LONG_GIFT: Gift = {
  v: 1,
  to: "Priya",
  from: "Tom",
  wrapping: {
    paper: "stars",
    ribbon: "cranberry",
    melody: "lullaby",
    tune: {
      scale: "pentatonic",
      root: 65,
      bpm: 92,
      notes: [
        [4, 1], [5, 1], [7, 2], [5, 1], [4, 1], [2, 2],
        [0, 1], [2, 1], [4, 1.5], [5, 0.5], [4, 2],
        [7, 1], [8, 1], [9, 2], [7, 1], [5, 1], [4, 2],
        [2, 1], [4, 1], [1, 1], [0, 3],
      ],
    },
  },
  objects: [
    {
      type: "letter",
      id: "lettr01",
      body:
        "Priya,\nThis year you moved flats twice, learned to make proper bread, and still answered every one of my 2am messages about whether the boiler was supposed to make that noise. (It was not.)\n\nI wanted to give you something that would last longer than a candle. So here is a small box of things: a few promises I intend to keep, a tune that sounds like our Sunday walks, and the tickets I have been hiding since October.\n\nThank you for being the calmest person I know when everything is on fire. I hope next year is a quiet one, with good bread in it.",
      signoff: "All my love,",
      underline: "the calmest person I know",
    },
    {
      type: "coupons",
      id: "coupn01",
      title: "Four promises from me",
      promises: [
        "One breakfast in bed, with the good jam",
        "A whole afternoon, phones in a drawer",
        "I will carry every box up the stairs next time you move, no complaining, not even a little sigh",
        "The last slice, no questions asked",
      ],
    },
    { type: "musicbox", id: "music01", title: "Our Sunday walk" },
    {
      type: "ticket",
      id: "tickt01",
      title: "Two seats at the winter concert",
      detail: "Row F, seats 12 and 13. Doors open at 7. I have checked: there is a bakery next door.",
      code: "WNTR-7F12-K93Q",
      url: "https://example.com/tickets/wntr-7f12",
      when: "Sat 14 Dec",
    },
  ],
};

export const SHORT_GIFT: Gift = {
  v: 1,
  to: "Sam",
  from: "Maya",
  wrapping: { paper: "dots", ribbon: "marigold", melody: "skipping", tune: null, backdrop: "midnight" },
  objects: [
    { type: "letter", id: "lettr02", body: "Happy birthday, you absolute legend. Thirty suits you.", signoff: "Love, Maya x" },
    {
      type: "coupons",
      id: "coupn02",
      title: "Two promises",
      promises: ["I walk the dog all week", "Movie night, your pick"],
    },
    { type: "musicbox", id: "music02", title: "A tune for Sam" },
    {
      type: "ticket",
      id: "tickt02",
      title: "A year of audiobooks",
      detail: "",
      code: "",
      url: "https://example.com/redeem/abc123",
      when: "",
    },
    {
      type: "ticket",
      id: "tickt03",
      title: "In the post",
      detail: "Something heavy and wonderful is on its way. It should arrive by Friday.",
      code: "",
      url: "",
      when: "By Friday",
    },
  ],
};
