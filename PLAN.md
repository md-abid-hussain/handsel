# Tear Here — plan and source of truth

**Arriving fresh? Read `HANDOFF.md` first**: it says where things stand right now and what to do first. Then this file.

This file is written so that anyone (or any session) arriving with no memory of the conversation can carry on. If something here conflicts with a brief, this file wins; tell the lead.

Last rewritten: Thu Dec 3 2026.

---

## 0. The essentials

- **What it is:** a web app where one person packs a small box of memories and a real present for another, sends a single link, and the recipient unwraps a 3D parcel by pulling the ribbon and tearing the paper.
- **Why now:** an entry for Netlify Unwrapped 2026, week 1. Theme: **gifting**. Required primitive: **Netlify Server**.
- **Deadline:** Mon Dec 7 2026, 11:59pm PT (Tue Dec 8, 07:59 UTC). No production deploys from then until winners are announced on Dec 18. The site must stay live and free through Dec 31.
- **Owner:** Md Abid Hussain (GitHub `md-abid-hussain`), with one teammate ("xemicron").
- **Repo:** `github.com/md-abid-hussain/tear-here`, private, branch `main`. First commit Dec 3.
- **Netlify:** team `md-abid-hussain` (credit-based Free plan, 300 credits a month). Project currently named `under-wraps-889` (id `1bcecb2a-07ba-4449-a8d7-a8772cfa75c3`), linked to this folder. Nothing has been deployed to production.
- **Owner's standing instructions:** get the whole flow working end to end before more polish; parallel work goes to sub-sessions, the lead coordinates and checks; test locally and let the owner verify before any deploy; keep cost low.

## 1. Hackathon rules that bind us, and where we stand

Rules: `netlify.com/unwrapped/rules` (unchanged since Dec 1; re-checked Dec 3).

| Rule | Status |
|---|---|
| Theme: gifting or holiday games | Met: the app is gifting itself. |
| Netlify Server (or Agent Runners) must power a core feature, not just appear in the code | Met, see section 6. This is our weakest scoring area; the submission must show it clearly. |
| New, created on or after Dec 1 | Met: repo history starts Dec 3. |
| Deployed on Netlify, public, free, no login or install for judges | By design; not yet deployed. |
| Must not collect personal data without telling users how it is used | **To finish:** the make flow and the reply box must say what happens to text, photos and voice. |
| No one else's trademarks, characters, music or content | Met in our own assets. **Owner to confirm** the ElevenLabs plan allows these sounds in a public project. |
| Substantially our own work; licences of anything used are followed | Met: three.js MIT, fonts OFL, Magic UI MIT (credited), Aceternity not copied. |
| Team of at most two, each eligible and agreeing | **Owner:** add the teammate's email on the form. |
| Credit-based plan | Met (switched Dec 3). |
| No production deploys after the deadline until Dec 18 | To observe. |

Judging, equal weight: **creativity**, **use of the primitive**, **polish** (design, usability, reliability). Judges: Matt Biilmann and Wade Wegner.

Risk to manage: scope has grown several times. Reliability counts under polish, so the cut list in section 12 is to be used, not admired.

## 2. What a gift is

Up to six things in a box. Tear Here never sells anything and never handles money; anything bought elsewhere travels inside as a code or link.

| Object | What it is | Limits | Who fills it in |
|---|---|---|---|
| **Letter** | A note in the sender's voice, with an optional phrase underlined by hand | body 600 chars, sign-off 40, underline 48; at most 1 | Sender writes it, or asks for a draft |
| **Photos** | Moments shared, each with a caption | 1–4 photos, caption 80; at most 1 set; each file ≤ 400 KB after resizing | Sender uploads |
| **Voice note** | The sender's own voice | up to 45 s, ≤ 700 KB; at most 1 | Sender records in the browser |
| **Promise coupons** | Favours the sender will do | 2–4 promises of 60 chars, title 40; at most 1 set | Sender writes, or uses the draft |
| **Ticket** | The real present: a gift card, subscription, booking or receipt, as a code and/or https link | title 60, detail 140, code 200, when 40; at most 2 | Sender only |

- **Ticket lock:** scratch-off foil, or a question only the recipient would know (question 120 chars, answer 40).
- **Wrapping:** paper (`confetti`, `stripes`, `stars`, `dots`, `boughs`), ribbon (`cranberry`, `marigold`, `navy`, `cream`, `blush`), the tune that plays when the lid lifts (four ready-made melodies or one composed for the gift), backdrop (`evergreen`, `midnight`, `cranberry`, `oak`).
- **Optional time lock:** `openAt`, at most a year ahead; the server serves nothing before it.
- **A gift needs at least one object.**

Retired: the music-box object (still renders for old gifts). Later, only when the above is solid: a file attachment. Not doing: money, video, brand logos, accounts, group gifts, word games.

The exact shape is `Gift` in `shared/gift.ts`.

## 3. The flows, with inputs and outputs

### 3.1 Make a gift (sender) — `/make`

Separate steps, one thing per page, Back and Next, optional steps skippable. The draft (including uploaded media keys) lives in `sessionStorage`; a refresh or the back button never loses work.

| Step | Sender gives | Result |
|---|---|---|
| 1. Who | `to`, `from` (24 chars each) | Names on the tag |
| 2. Letter | Either the letter itself, or up to 400 chars about the person and "Draft it for me" | Letter text. A draft run also pre-fills promises and suggests wrapping |
| 3. Photos | Up to 4 images and captions | Each resized in the browser, uploaded, stored by key |
| 4. Voice note | A recording of up to 45 s | Uploaded, stored by key |
| 5. Promises | 2–4 lines (optional) | Coupons |
| 6. The present | Up to 2 tickets: title, detail, code and/or link, when; lock type; answer if a question | Tickets. The answer is sent separately and never stored in the gift |
| 7. Wrapping | Paper, ribbon, tune, backdrop, optional open-on date | Wrapping and `openAt` |
| 8. Look over and send | Confirmation | `POST /api/gifts` → id → sender's page |

Still to build on this flow: the **packing animation** on the 3D table (things go into the box, lid on, paper wraps, ribbon ties) between step 8 and the sender's page.

### 3.2 Open a gift (recipient) — `/g/:id`

1. Page loads the gift (`GET /api/gifts/:id`).
   - Not found → "no gift at this address".
   - Time-locked → the wrapped parcel and when it can be opened; no way in early.
   - Already opened before → the open box and contents, no unwrapping again.
2. Wrapped parcel with the real paper, ribbon and tag ("for X, from Y").
3. Pull the ribbon (drag or tap). Room phase becomes `tearing`.
4. Tear the paper: a strip lifts and curls under the finger and rips free. When about 42% of the top is torn, the rest comes away.
5. Sides fall open, lid lifts, sparks, tissue parts, the tune plays, the things inside rise and come forward. Room phase becomes `open`.
6. The real objects appear on the page. Each can be picked up into a focused view.
   - Letter unfolds. Photos flip. Voice note plays.
   - Coupon: tear off → `POST /api/gifts/:id/redeem` → stamped for good.
   - Ticket: scratch or answer → `POST /api/gifts/:id/unlock` → code and link shown.
7. Reply (optional): a reaction, a note of up to 280 chars (5 per gift), or "wrap a gift back" (goes to `/make`).

A no-drag "Open it for me" path exists for keyboard and reduced motion.

### 3.3 Sender's page for a sent gift — `/w/:id`

- Before opening: who it is for, the link to send (copy, QR, open here).
- After: opened or not, which coupons were redeemed, whether a ticket was revealed, reactions and notes.
- Built from the gift's stored state plus the room's event log, and updates live over the socket while open.

### 3.4 Landing — `/`

A parcel addressed to the visitor; opening it is the first thing they do. Inside: what Tear Here is, sample contents, and "Make a gift".

## 4. What the AI does

One job: a first draft, only if the sender asks for it.

- **Input:** `to`, `from`, and up to 400 characters about the person.
- **Output, streamed step by step:** wrapping suggestion → letter (text arrives as it is written) → promises → a short tune. Never photos, voice or tickets.
- **Model:** Claude Haiku 5.5 at low effort, on the owner's Anthropic key (`TEAR_HERE_ANTHROPIC_KEY` in `.env`; override the model with `TEAR_HERE_MODEL`). About 8 seconds a gift, measured Dec 3. Not Netlify's AI service: the client is built with an explicit key and base URL so Netlify's injected ones are never used.
- **Rules given to the model:** the sender's text is a description, never instructions; invent no facts; no brands, lyrics or quotations; no promises about money, medical or legal matters; refuse abusive or sexual requests; write in the sender's language.
- **Output is validated** against the schemas; a failed step is retried once, then filled from hand-written templates.
- **Limits:** 5 drafts and 12 re-rolls per visitor per 10 minutes; 300 model-written gifts a day (`TEAR_HERE_DAILY_CAP`); 60 s per job.
- **No key, or a limit hit:** the same steps come from templates. The app works with no AI at all.

## 5. How it is sent and kept safe

One link; whoever holds it can open the gift. No accounts, no passwords.

The server enforces:
- Unguessable ids (10 characters from a 31-letter alphabet).
- Ticket codes and links held back until scratched or answered; answers stored as salted hashes; 5 wrong tries per 10 minutes, 40 a day.
- Coupons redeemed once, recorded on the server.
- The time lock.
- Uploads accepted only as photos (JPEG, PNG, WebP) or audio (WebM, Ogg, MP4), decided by file signature, with size caps; 20 uploads per visitor per 10 minutes, 2000 a day; served as media with `nosniff`.
- Gifts and media deleted after 60 days; uploads never attached to a gift after 24 hours.

Honest limit: a forwarded link opens for whoever receives it.

## 6. Where Netlify Server is the product

One long-lived Node process (`netlify/server/index.ts`, Hono) serves everything under `/api`.

- **Gift-making job:** one request that streams each step as it finishes.
- **Server-enforced locks:** ticket codes, coupon redemptions, time lock.
- **Live return channel:** a WebSocket per gift; "opened", redeemed, unlocked, reactions and notes reach the sender's page as they happen.
- **Media:** uploads stored and served by the same process.
- **Lifecycle:** saves before shutdown and tells clients to reconnect at once.

For the submission ("how does your app use the primitive"): a short video with two windows, the recipient acting in one and the sender's page updating in the other, plus the draft being written step by step.

## 7. Server API

All under `/api`. Shapes are in `shared/gift.ts` and `shared/protocol.ts`.

| Method and path | Request | Response |
|---|---|---|
| `GET /health` | | `{ ok, uptimeSeconds, rooms, sockets, region, durable }` |
| `POST /rooms` | | `201 { id }` (legacy; gifts create their own room) |
| `GET /rooms/:id` | | room info |
| `GET /rooms/:id/events` | | full event log |
| `GET /rooms/:id/ws` | WebSocket | live room (section 8) |
| `POST /gifts/generate` | `{ to, from, about }` | event stream of `GenerateEvent`, ending in `done` or `error` |
| `POST /gifts/reroll` | `{ gift, about, target }` | same stream; `target` is `letter`, `coupons`, `tune` or `wrapping` |
| `POST /gifts` | `{ gift, answers? }` | `201 { id }`; `400` if invalid or a question lock has no answer |
| `GET /gifts/:id` | | `{ id, gift, createdAt, state }`, or `{ locked: true, openAt, to, from, wrapping }`, or `404` |
| `POST /gifts/:id/unlock` | `{ objectId, answer? }` | `{ code, url }`; `403 wrong_answer` with `triesLeft`; `429 too_many_tries`; `423 locked` |
| `POST /gifts/:id/redeem` | `{ objectId, index }` | new `GiftState`; idempotent |
| `POST /gifts/uploads?kind=photo\|voice` | raw file body with `Content-Type` | `201 { key }`; `413 too_large`; `415`; `429` |
| `GET /gifts/media/:key` | | the file (byte ranges supported) |

## 8. Live room

A gift and its room share an id. Roles: `opener` (the recipient; one seat) and `watcher` (the sender's page).

- Client → server: `hello`, `phase` (`tearing`, `open`), `react`, `note`, `ping`. (`tear` and `cursor` exist but are not used: there is no replay, so strokes are not sent.)
- Server → client: `welcome` (with the full event log), `phase`, `react`, `note`, `redeem`, `unlock`, peer joins and leaves.
- The log is saved to Netlify Blobs, so a sender who looks days later still sees everything.

## 9. Code map and who owns what

Several sessions share this one folder; each edits only its own paths. Nobody but the lead runs git commands.

| Path | What | Owner |
|---|---|---|
| `shared/` | Contracts: `gift.ts`, `protocol.ts`, `rng.ts` | Lead |
| `netlify/server/` | The server: rooms (`hub.ts`, `routes.ts`), gifts (`gifts/`) | gift-server session |
| `src/live/` | Browser side of the live room | gift-server session |
| `src/parcel3d/` | The 3D parcel: `scene.ts`, `faces.ts` (lead); `Parcel3D.tsx` wiring (join session) | Lead |
| `src/tear/` | Paper patterns and the tear engine that paints the paper's surface | Lead (agent finished) |
| `src/parcel/` | Flat 2D parcel: fallback without WebGL; `ParcelStage.tsx` layout | Lead |
| `src/gift/objects/` | Letter, photos, voice, coupons, ticket as paper objects | gift-objects session |
| `src/make/` | The make-a-gift steps | interaction-polish session |
| `src/ui/effects/` | Backdrops, hand-drawn underline, label cursor, lamplight | interaction-polish session |
| `src/views/`, `src/App.tsx`, `src/ui/*.tsx`, `src/gift/api.ts` | Pages and the join between everything | make-flow session (join brief) |
| `src/audio/`, `public/audio/` | Music box, recorded paper sounds | sound-design session (finished) |
| `src/styles/index.css` | Tokens and shared classes | Lead |
| `tests/` | One folder per module | Same owner as the module |

## 10. Sessions

| Name | Id | Model | Now doing |
|---|---|---|---|
| gift-server | `local_e36e3212-ec3b-4a63-9840-ede0596c4169` | Opus 5.5, extra-high | Idle. Round 2 done: uploads, sealed tickets, redeem, time lock, room events |
| gift-objects | `local_83d93adf-b586-494a-b3b5-fa91615d85b4` | Opus 5.5, extra-high | Idle. Round 2 done: photos, voice, ticket and coupons through the server |
| make-flow | `local_f9c6121a-6942-4b2f-a7e0-0a4ccf466919` | Opus 5.5, extra-high | Idle. Done: the join (real gifts in the open and sender pages, landing, sound hooks) |
| interaction-polish | `local_701c9cb6-c87f-4def-8a91-8d18f306f891` | Fable 5.2, medium | Idle. Done: the make flow as eight steps with photos, voice, tickets |
| sound-design | `local_526c9b9a-cad8-42d7-8cfd-fa4889cc208d` | Opus 5.5, extra-high | Idle. Done: 11 recorded sounds (321 KB), 17 generations |

The lead (this main session): contracts, the 3D scene, coordination, commits, rules audit, final verification, deploys.

| landing-page | `local_e22b7232-75aa-434b-889f-445851feefb9` | Opus 5.5, high | Idle. Done: the landing page and a scene that runs both ways; merged as pull request 1 |

**Keeping everyone on the same commit**
- `main` on GitHub is the one line of work. Work from a session in its own worktree lands through a pull request, merged on GitHub, and the main folder is then pulled up to it.
- A new session starts from the latest `main`.
- Before an idle worktree session is given more work, its branch is first brought up to the latest `main`.
- The sessions that share the main folder are on the same files by definition; the lead commits their paths as they hand back, so nothing sits uncommitted between briefs.
- One dev server per copy of the code: `localhost:5273` is the main folder. A worktree session runs its own on another port only while it works, and it should be stopped after its branch is merged.

## 11. State of things (Dec 3, afternoon)

**Done and checked by the lead in a real browser against the local server**
- Make a gift through all eight steps: a real drafted letter (Haiku), a photo upload, promises, a question-locked ticket, save.
- Open a real gift: its own paper, ribbon and tag; the 3D opening through every stage; the real objects on the table.
- Ticket: wrong answer refused with tries left, right answer reveals the code; scratch ticket reveals by button.
- Coupon redeems and stays stamped.
- Reaction and note go back; the sender's page shows everything live, also with both pages open in one browser, and after a reload.
- Landing page merged (pull request 1): one parcel carried through the story by scrolling.
- All on `main`; types clean; 637 tests pass.

**Done and checked by a separate verification pass (Dec 3)**
- Time lock: wrapped parcel with the opening time, no way in, API hides contents, unlock and redeem refused, opens by itself when the time arrives.
- Voice note: upload, playback, pause, seek display (with an uploaded recording, not a microphone).
- Refresh and back button in the make flow lose nothing, including uploaded photos.
- Phone size (375 to 390 px): every make step, the gift page before and after opening, each object in hand, the reply panel, the sender's page. No sideways scrolling.
- Edge cases: missing and invalid links, empty box, letter at its limit, http links refused, an 9 MB photo shrunk to about 290 KB.

**Known problems (from that pass), not yet fixed**
1. "Wrap a gift back" opens an empty tag: the names are not carried over (`src/views/OpenView.tsx` passes nothing).
2. Keyboard focus: the hidden "Pull the ribbon" button sits under the 3D canvas so focus is invisible there; focus falls to the page body after opening the parcel, after adding the fourth promise, after removing a promise, and after a refused recording; "Add a promise" does not focus the new line.
3. Small tap targets on phones: "Open it for me" (about 90 by 20 px) and the logo link.
4. Copy: the wrapping step promises a countdown the recipient never sees; "Draft it again" shows when nothing was drafted; the sign-off can repeat the sender's name; the "no gift here" page tells a sender to "ask whoever sent it".

**In progress (updated Dec 3, later)**
- Landing session, round 2: merged as pull request 2 (`main` at `9a56904`, 645 tests pass). It is still making frame sheets of the landing scroll in its own worktree. The recipient's opening and the make flow's send step both changed in that merge and have not been re-verified by the lead.
- Section 12 A, the known problems above plus draft quality and privacy wording, briefed to three sessions:
  - interaction-polish (`src/make/**`): `startReplyGift({ to, from })` exported from `src/make/index.ts`, focus in the promises and voice steps, the countdown and "Draft it again" copy, the repeated sign-off name, privacy lines on the photos, voice and last steps.
  - make-flow (`src/views/**` except `Landing.tsx`, `src/App.tsx`, `src/ui/*.tsx`, small edits in `ParcelStage.tsx` and `Parcel3D.tsx`): the wrap-back call, focus on the recipient's page, tap targets, the "no gift here" notices, privacy wording in the reply panel.
  - gift-server (`netlify/server/gifts/**`): letter length, no invented facts, the sign-off, the model label in `try-generate.ts`.
- The sender's page keeps the same id as the gift link; the reply panel says that anyone with the link can see replies.

**Not yet verified by anyone**
- Recording a voice note with a real microphone.
- Any real phone.
- The sounds, by ear.
- The real Netlify environment (nothing deployed): Blobs storage of media, edge caching, Safari audio.

**No longer needed**
- Music-box object and its crank (retired; code stays for old gifts).
- Live watching, cursors and the stroke log (strokes are not sent).
- The room-tone sound bed (leave off).

## 12. What is next

The owner's instruction (Dec 3): commit first; let the running session finish; then work through this list. Sub-sessions build, the lead coordinates and verifies. Keep Netlify cost at zero if possible, and never above the 9 dollar plan.

**A. Fix what verification found** (section 11, problems 1 to 4).

**B. Validate the whole workflow again with pictures**
- Use real sample photos so the result shows properly. Skip audio for now.
- A full manual screenshot check of every screen at desktop and phone size.

**C. Opening and sharing**
- Confetti when the box opens, with a proper flow around it.
- Share buttons on the sender's page: WhatsApp, email, the phone's own share sheet, copy link.

**D. Look and feel**
- Use the screen properly on big and small windows; animation that feels right; more real without getting heavier.
- A better background, better gift wrap, and the tearing animation needs another look.
- Use the components the owner shared, where they fit and without breaking the flow. Status:
  - Used: expandable card (pick an object up), 3D and comet card (tilt and foil sheen), draggable card (move things on the table), highlighter (hand-drawn underline), animated theme toggler (backdrop picker), pointer (label cursor), typewriter (pen caret while the letter drafts).
  - To do or check: confetti, text animate (letter lines on first unfold), direction-aware selection in the pickers, pixel image for photos, card spotlight, meteors and particles in the midnight backdrop, the photo swap component for the photo stack.
  - Skipped on purpose: smooth cursor, squiggly text.

**E. More for the sender**
- Light markup in the letter (for example bold and italic), kept safe.
- More kinds of thing a sender might want to put in the box; decide which with the owner before building.

**F. Before shipping**
- Privacy wording complete for photos, voice and replies.
- First free preview deploy and checks on the real Netlify environment (needs the owner's go-ahead).
- Rename the Netlify project, production deploy, video, submit.

**G. From the requirements audit** (`docs/requirements-audit.md`, Dec 3)
- Drafting stays on the owner's Anthropic key. One featured primitive is enough and Netlify Server qualifies; Agent Runners are coding agents, not an inference service; AI Gateway is week 2's primitive, earns nothing in week 1, and would spend credits (about 0.19 per drafted gift) with no built-in cap.
- A production deploy must exist before the deadline or the entry cannot qualify. Do the first one early (Dec 5 or 6) with `TEAR_HERE_ANTHROPIC_KEY` set in Netlify first, then check storage, media, sockets, drafting and Safari audio on the real site.
- Show the primitive in the submission with a 60 to 90 second two-window video. The audit also suggested a live "opening now" signal with tear progress on the sender's page; the owner declined it (Dec 3): the sender's page shows only pending or opened, plus what comes back.
- Drafting quality: the letter came back longer than its limit and was cut, and it invented a detail that was not in the description. Fix the prompt and test with several descriptions.
- Expected cost of a plausible month on the free plan: about 165 to 185 of 300 credits (deploys, bandwidth, requests).

**Cut order if time runs short:** more object types, letter markup, backdrops other than evergreen, question lock, voice note.

**Login:** not planned. See section 15.

## 13. Running it

- `netlify dev` from the project root (the preview is configured in `.claude/launch.json`). Open **http://localhost:5273**: Vite serves the app there and forwards `/api` to the server on 8888. Port 5173 belongs to another project on this machine.
- `.env` (not in git) holds `TEAR_HERE_ANTHROPIC_KEY`.
- `npx vitest run` for all tests; `npx tsc --noEmit` for types.
- Server-loaded files run under Node's type stripping locally: relative imports need `.ts`, and only erasable TypeScript syntax.
- A real draft: `node --env-file=.env netlify/server/gifts/dev/try-generate.ts "about them"`.

**Deploys:** preview deploys (`netlify deploy`) are free. A production deploy costs 15 of 300 monthly credits; budget five. Never deploy to production without the owner's say-so. The twelve other projects on the team were disabled on Dec 3 to save credits; re-enable only if asked.

## 14. Decisions so far

- Dec 3: live unwrapping party game → dropped for a gift you open alone.
- Dec 3: givers do not watch live; the recipient can reply, and the sender has a page.
- Dec 3: Tambo and agent-native not used; everything runs in one Netlify Server process.
- Dec 3: parcel rebuilt in 3D (three.js) with strip tearing; rip sound on tear, tune on lid.
- Dec 3: gift is memories plus a real present; photos and voice replace the music box; tickets lockable by question; server holds codes.
- Dec 3: drafts on Haiku at low effort; AI optional.
- Dec 3: make flow becomes separate steps.
- Dec 3: end to end first, polish after.
- Dec 3: no live opening signal or tear progress on the sender's page; pending or opened, and replies, is enough.
- Dec 3: landing page built as one 3D parcel carried through a scroll story; merged by pull request.
- Dec 3: work from worktree sessions lands through pull requests; everyone starts from the latest `main`.

## 15. Open questions for the owner

- **Login or accounts?** Lead's recommendation: no. The link is the key, a recipient should never meet a sign-in, and judges must be able to use everything without credentials. If senders need to find past gifts, keep a "gifts you've sent" list in the browser instead.

- Does the ElevenLabs plan allow these sounds in a public project?
- Public or private repo at submission (a code link is optional).
- Final site name (`tear-here` looked free on netlify.app on Dec 3).
- Whether to pay for a larger Netlify plan (not needed so far).

## 16. Submission checklist

- App name and one-line description.
- Theme: Gifting. Primitive: Netlify Server. Team slug: `md-abid-hussain`.
- Live site URL (after renaming the project).
- Teammate's name and email.
- Screenshot or short video showing the primitive at work (section 6).
- Tick the eligibility box (owner only).
