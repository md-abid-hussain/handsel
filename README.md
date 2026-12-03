# Handsel

*a little something*

Handsel lets one person pack a small box for another and send it as one link. Inside can go a letter, a few photos, a voice note, promises to tear off as coupons, and a ticket carrying the real present as a code or link. The other person opens the link, unties the ribbon and tears the paper open, then takes things out one at a time.

Built for Netlify Unwrapped 2026 (theme: gifting), on Netlify Server.

Live at https://handsel-gift.netlify.app.

![The landing page: a wrapped parcel beside the words "Send a present they get to tear open"](screenshots/landing.jpg)

| The gift arrives wrapped | What the recipient does shows up for the sender |
|---|---|
| ![Left, a wrapped parcel waiting to be opened. Right, the sender's page saying it has not been opened yet](screenshots/gift-and-senders-page.jpg) | ![Left, a ticket showing its code after the right answer. Right, the sender's page saying the ticket was revealed](screenshots/ticket-revealed-live.jpg) |

In the two pictures above, the left half is the recipient's page and the right half is the sender's page for the same gift, both on the live site.

## How it works

**The sender** (`/make`) goes through a few short steps:
- Who it's for, and a letter. They can write it themselves or ask for a draft.
- Photos, a voice note, promises and the present.
- Paper, ribbon, a tune and a table. Optionally, a date before which it stays shut, and a limit of the first 1, 2, 3, 5 or 10 people who may open it.
- "Wrap and get the link" packs the box and leads to the sender's own page for that gift.
- No account is needed. Gifts you've sent (`/sent`) lists them in that browser. A four-word code, made on the first gift, brings the list to another phone or computer.

**The recipient** (`/g/:id`):
- Pulls the ribbon and tears the paper with a finger, or presses "Open it for me".
- Unfolds the letter, looks at the photos, plays the voice note, tears off a promise, and scratches the foil off the present or answers the sender's question.
- Can send back one reaction, a few short notes, or wrap a gift back.

**The sender's page** (`/w/:id`):
- Shows whether the gift has been opened, and what came back: promises redeemed, the present revealed, reactions and notes.
- Updates as things happen, and plays the replies again on each visit.
- The sender can delete the gift there at any time.

## Where Netlify Server is the product

Everything under `/api` is one long-lived Node process (`netlify/server/index.ts`, Hono on `@netlify/server`). It is not a set of functions: the features below depend on a process that stays up.

- **A live room per gift.** A WebSocket per gift carries "opened", redeemed promises, revealed presents, reactions and notes to the sender's page as they happen. The room's log is saved to Netlify Blobs, so a sender who looks days later still sees everything.
- **A streamed draft.** One request reads the sender's description into a short brief, then streams a wrapping suggestion, the letter, promises and a tune, each as it is written. Every part is checked against its schema and falls back to hand-written templates. The model is called from the server on the owner's own key, with per-visitor and daily limits.
- **Codes held on the server.** A ticket's code or link never reaches the page until the foil is scratched or the question answered. Answers are stored as salted hashes, and tries are limited.
- **Rules the server enforces:**
  - The time lock: nothing inside is served before the date.
  - The open limit: places are kept as salted hashes of browser ids.
  - Promises redeem once.
  - Uploads are checked by file signature and size.
  - Delete works only with the gift's owner key, and removes the gift, its photos and voice note, and every reply.
- **Sender codes.** A sender's list of gifts is stored encrypted under a key derived from their four-word code. The code itself is never stored.
- **Shutdown.** The process saves every room before it stops and tells open pages to reconnect at once.

## Run it locally

You need Node 24, and the Netlify CLI for `netlify dev`.

```sh
npm ci
cp .env.example .env    # optional: set TEAR_HERE_ANTHROPIC_KEY for real drafts
netlify dev
```

Open **http://localhost:5273**. Vite serves the pages there and forwards `/api`, including WebSockets, to the server process on port 8898. Don't open 8898 itself: locally it answers every path.

Without a key, drafts come from the hand-written templates, and the rest of the app works the same. `TEAR_HERE_MODEL` and `TEAR_HERE_DAILY_CAP` are optional overrides.

## Test and build

```sh
npx tsc --noEmit     # types
npx vitest run       # tests
npm run build        # the pages, into dist/
```

## Deploy

The live site is the Netlify project `handsel-gift`. On Netlify, `netlify.toml` builds with `npm run build` on Node 24 and publishes `dist/`. `netlify/server/index.ts` runs as Netlify Server on `/api/*`. Gifts, media, room logs and sender lists are kept in Netlify Blobs. Set `TEAR_HERE_ANTHROPIC_KEY` in the site's environment variables before the deploy that should use it. On the live site it is stored as a secret, so `netlify env:list` does not show it.

## Folders

| Path | What |
|---|---|
| `src/views/` | The pages: landing, open a gift, the sender's page, Gifts you've sent |
| `src/make/` | The make-a-gift steps |
| `src/gift/objects/` | Letter, photos, voice note, promises and ticket as objects on the table |
| `src/parcel3d/`, `src/tear/`, `src/parcel/` | The 3D parcel, the paper and the tear, and a flat fallback without WebGL |
| `src/landing/` | The landing page's story |
| `src/live/` | The browser side of the live room |
| `src/audio/`, `public/audio/` | The music box (synthesised), the recorded tunes it plays when the lid lifts, and the recorded paper sounds |
| `src/ui/` | Shared pieces: header, logo, reply panel, share buttons, effects |
| `shared/` | The contract between pages and server: gift shape, limits, socket messages |
| `netlify/server/` | The server: rooms, gifts, drafting, media, sender codes |
| `tests/` | One folder per part |

## Privacy

- Gifts, their photos and voice notes, and every reply are kept 30 days, or less if the sender deletes them. Anyone with the link can open a gift, unless the sender lets in only the first few.
- Names and the words about the person go to an outside AI writing service only when the sender asks for a draft.
- There are no accounts. Browser ids are used to count opens on a limited gift, and IP addresses only for rate limits.

## Credits and licence

`CREDITS.md` lists the libraries, fonts, borrowed interface ideas and the sounds. The code is under the MIT licence (`LICENSE`).
