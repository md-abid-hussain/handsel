/**
 * The gift inside the parcel on the front page: written by hand, never
 * saved, and never sent to the server.
 */
import type { Gift } from "../../shared/gift";

export const SAMPLE_GIFT: Gift = {
  v: 1,
  to: "you",
  from: "Tear Here",
  wrapping: { paper: "confetti", ribbon: "cranberry", melody: "lullaby", tune: null },
  objects: [
    {
      type: "letter",
      id: "sampleltr",
      body:
        "You just opened a gift.\n\nThis is what yours will feel like to the person you make one for: a letter in your words, a few promises they can tear off when they want them, and the real present tucked underneath.\n\nIt takes about a minute to make.",
      signoff: "From all of us at Tear Here",
      underline: "a letter in your words",
    },
    {
      type: "coupons",
      id: "samplecpn",
      title: "A few promises",
      promises: ["One slow breakfast, made by me", "An afternoon with our phones away", "The last slice, no questions asked"],
    },
    {
      type: "ticket",
      id: "sampletkt",
      title: "A gift card for the bookshop",
      detail: "Spend it on something you would never buy for yourself.",
      code: "BOOK-4F7K-2Q9M",
      url: "",
      when: "",
    },
  ],
};
