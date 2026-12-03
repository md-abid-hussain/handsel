# Tear Here — build plan

**One line:** Pack a small box of memories and a real present for one person, and send it as a link they tear open.

**Entry:** Netlify Unwrapped, week 1, theme *gifting*, primitive *Netlify Server*.
**Deadline:** Mon Dec 7 2026, 11:59pm PT (Tue Dec 8, 07:59 UTC). No production deploys after that until Dec 18.

> **Changed Dec 3 (latest):** a gift is now mainly memories plus a real present. Photos and a voice note replace the music box. Tickets can be locked behind a question as well as scratch-off foil, and the server holds their codes back until unlocked. Givers do not watch the opening live.

---

## 1. What goes in the box

Up to six things. Tear Here never sells anything and never handles money: anything bought elsewhere travels inside as a code or link.

| Object | What it is | Who fills it in | What the recipient does |
|---|---|---|---|
| **Letter** | A note in the sender's voice | AI drafts it; sender edits | Unfolds and reads; one phrase can be underlined by hand |
| **Photos** (1–4) | Moments shared, each with a line written on it | Sender uploads | Picks them up, flips through |
| **Voice note** (up to 45 s) | The sender's own voice | Sender records in the browser | Plays it |
| **Promise coupons** (2–4) | Favours: "one breakfast in bed" | AI drafts them; sender edits | Tears one off; redeemed for good on the server |
| **Ticket** (up to 2) | The real present: a gift card, subscription, booking or receipt, as a code or link | Sender only | Scratches foil, or answers a question only they would know, to reveal it |

Wrapping, chosen by the sender (AI suggests): one of five papers, ribbon colour, the tune that plays when the lid lifts, and the table backdrop.

Optional: **open on a date.** The server will not hand over the contents before then.

**Retired:** the music-box object (the tune still plays on opening).
**Later, only once the above is solid:** a file attachment, snow globe, group gifts.
**Not doing:** collecting or sending money, video, brand logos, accounts.

## 2. How it is sent, and how it is kept safe

One link. Whoever has it can open the gift, like a shared document link. No accounts and no passwords.

What the server enforces:
- **Unguessable links:** ten random characters.
- **Ticket codes held back:** the code and link are not in the page until the recipient scratches or answers. Answers are stored only as a salted hash; wrong tries are limited.
- **Coupons redeemed once:** recorded on the server, shown to the sender.
- **Time lock:** nothing is served before the chosen date.
- **Uploads checked:** photos and voice only, by file signature, with size caps; served as media, never as pages.
- **Limits on the AI:** per-visitor and daily caps, so a public page cannot run up the bill.
- **Expiry:** gifts and their media are deleted after 60 days.

Honest limit: a forwarded link opens for whoever receives it.

## 3. The flow

**Sender**
1. Describe: who it's for, who it's from, a few lines about them.
2. Watch the box being made: paper, letter, promises, tune.
3. Edit anything; add photos, a voice note and tickets; choose wrapping and backdrop.
4. Watch it being packed: things go into the box, lid on, paper wraps, ribbon ties.
5. Get one link to send, and a private page for this gift.

**Recipient**
1. Sees the wrapped parcel with its tag.
2. Pulls the ribbon, tears the paper, the lid lifts.
3. The things inside rise out and come forward; each can be picked up.
4. Reads, looks, listens, redeems, unlocks.
5. Can send a reaction, a note, or a gift in return.

**Sender's page for a sent gift**
- Opened or not; which coupons were redeemed; whether the ticket was revealed; any reaction, note or return gift.
- Updates on its own if it is open at the time.

## 4. What the AI does

One job: from the sender's three inputs it drafts the letter and the promises, suggests the wrapping and composes the opening tune. Everything is editable and nothing is sent unedited. It never writes tickets, never sees photos or voice.

- Runs on the owner's Anthropic key on the server (Claude Sonnet 5.5 by default), not Netlify's AI service.
- Told to treat the sender's text as a description, not instructions; no invented facts, brands, lyrics or quotations; no promises about money, medical or legal matters; refuses abusive requests.
- If the key is missing or a limit is hit, the same steps are filled from hand-written templates.

## 5. Where Netlify Server is the product

- **The gift-making job:** a long-running request that streams each step as it finishes.
- **Server-enforced locks:** ticket codes, coupon redemptions and time locks live on the server.
- **The return channel:** opened, redeemed, unlocked, reactions and notes reach the sender's page as they happen.
- **Media:** uploads stored and served by the same process.

## 6. Look and feel

- A real 3D parcel on a felt table under a warm lamp: foil-printed paper, satin bow, kraft box, tissue, out-of-focus lights behind, dust in the light.
- Tearing lifts a strip of paper that curls under the finger and rips free.
- Objects are paper goods: letter, prints, coupons, ticket. They tilt, catch light, and can be picked up.
- Display type Caprasimo, body Hanken Grotesk, handwriting Caveat for words a person wrote.
- Ideas borrowed from Magic UI and Aceternity UI for motion only, restyled as paper and foil.
- Sound: paper, ribbon and lid effects generated with ElevenLabs; a synthesised music-box tune on opening.
- Works on Android and iPhone browsers; reduced-motion and keyboard paths throughout.

## 7. Architecture

- **Client:** Vite, React, TypeScript, Tailwind, Motion, three.js for the parcel.
- **Server:** one Netlify Server process (Hono) under `/api`: rooms and replies, gift-making, save and load, uploads, unlock, redeem.
- **Storage:** Netlify Blobs for gifts, media, replies and room logs.
- **Shared contracts:** `shared/gift.ts` and `shared/protocol.ts`, used by both sides.
- **Local run:** `netlify dev`, opened on port 5273.

## 8. Rules checklist

- New since Dec 1; repo history starts Dec 3.
- Netlify Server powers core features (section 5).
- Public, free, no login, no install.
- Original or generated-for-this-project audio and artwork; no brand logos or characters.
- Privacy note in the flow: what is sent to the AI provider, what is stored, for how long.
- No payments handled.
- Stay live through Dec 31; no production deploys Dec 8–18.

## 9. Build order

| When | Goal |
|---|---|
| Thu Dec 3 | 3D parcel and opening; server rooms; gift-making job; objects and make flow built separately |
| Fri Dec 4 | Join it all: make → save → open a real gift; photos, voice, locked tickets; server-held redemptions |
| Sat Dec 5 | Packing animation; sender's page with everything that came back; phone pass |
| Sun Dec 6 | Polish pass on every screen; time lock; backdrops; sound mix |
| Mon Dec 7 | Playtest on real phones; final deploy; Loom; submit |

Nothing is deployed until it has been checked locally.

**Credit budget:** at most 5 production deploys (75 of 300 credits). Everything else on free previews.

**Cut order if time runs short:** return gift, time lock, backdrops other than evergreen, question lock.

## 10. Still to decide

- Whether the sender's page shows a replay of the opening.
- Whether the GitHub repo is public.
- Final site name (`tear-here` looked free on netlify.app on Dec 3).
