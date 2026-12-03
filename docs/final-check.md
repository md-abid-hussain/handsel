# Final check: Handsel against the Netlify Unwrapped rules

Written Thu Dec 3 2026, evening, against `main` at `447350b` plus pull request 31 (README, licence, credits). The rules, landing page and submit page were read the same evening. Their pages say they were updated at 13:39 UTC on Dec 3; the rules' footer says "Last updated: December 1, 2026". `docs/requirements-audit.md` is the morning's reading, with exact quotes. Updated later the same evening: production was deployed from `main` at `da88317`, and the Netlify project was renamed `handsel-gift` (the rows on deploying, and "What remains", 1, 2 and 7). Updated again: the owner set `TEAR_HERE_ANTHROPIC_KEY` in Netlify, production was redeployed from `890213a`, and drafting on the live site uses the model ("What remains", 2).

## What changed on Netlify's pages since this morning

- **Nothing in the rules that affects us.**
  - Dates, eligibility, what to build, the deploy and "free through December 31, 2026" requirement, the content rules, judging and prizes read as before.
  - Judging is still creativity, use of the primitive, and polish, weighted equally.
- **The submit page shows only "Sign in to submit"** without a login, so its fields and limits could not be seen.
  - The landing page's FAQ lists what it asks for: "Your name and email, your app's name and a one-line description, its live Netlify site URL, your Netlify team, the theme you picked, the Netlify primitive you used, and a line on how your app uses it". A code link is optional.
  - The rules (§4) list the URL, track and theme, primitive, team slug, and teammates' names and emails. Where the two differ, the rules win.
- **Wade Wegner's title** is "CPO" in the rules and "SVP of Product" on the landing page. It does not matter to us.
- **One rule worth repeating:** "Each person can use only one Netlify account."

## Requirement by requirement

| Requirement (rules §) | Status | Evidence | Action |
|---|---|---|---|
| Theme: gifting or holiday games (§3) | Met | The app is a gift: a box packed for one person, opened from a link (`README.md`, landing page) | None |
| A featured primitive powers a core feature, not just in the code (§3, §7 pass/fail) | Met | One long-lived Netlify Server process (`netlify/server/index.ts`, `@netlify/server`, `config.path = "/api/*"`) holds a WebSocket room per gift, streams the draft, keeps ticket codes and answer checks, enforces delete, the time lock and the open limit, and stores sender codes. Without it nothing opens, nothing comes back to the sender, and no ticket reveals | Show it in the submission text and video (below) |
| New, created on or after Dec 1 (§3) | Met | First commit `e589e8f`, 2026-12-03 12:18 +05:30; all 122 commits are dated Dec 3 | None |
| Deployed on Netlify (§3) | Met | Production was deployed from `main` at `da88317` on the owner's word ("when all done deploy in prod", 2026-12-03), and again from `890213a` once the drafting key was set. It is the published deploy of the project `handsel-gift` (renamed from `under-wraps-889`, same project id). Live at https://handsel-gift.netlify.app: the pages answer 200 and `/api/health` answers `ok`; the lead also checked the tunes and saving and reading a gift | Submit https://handsel-gift.netlify.app. Judges see its last production deploy before Mon Dec 7, 11:59pm PT; see "What remains", 1 and 2 |
| Publicly accessible and free through Dec 31, no payment or install (§3) | Met | Live at https://handsel-gift.netlify.app. No login or account for sender or recipient. The free credit plan is enough: the morning's estimate was 165 to 185 of 300 credits a month. A pause from running out of credits does not disqualify | Keep the site up; don't pay for anything |
| Login: give test credentials if needed (§3) | Not needed | No accounts anywhere (claim `no-accounts`) | None |
| Netlify Terms of Use (§3) | Met as far as seen | Nothing in the app conflicts | None |
| Personal data only with telling users how it's used (§3) | Partly | See the walk below. Every place a person types or uploads something says what happens to it. Two background uses are not told on a page: browser ids for the open limit (told to the sender, not the recipient), and IP addresses for rate limits (told only in the README) | Owner to decide whether to add one line (see "What remains", 6) |
| No one else's trademarks, characters, music or content without permission (§3) | **Partly: owner decided** (the name; the YuE2 tunes) | A US trademark application for HANDSEL (serial 99551033, filed Dec 16 2025 by Fieldbook Studio, LLC, class 35, pending per a third-party aggregator dated May 2026), and an online gifting business that calls itself Handsel (hardiegrant.com.au/au/hgx/handsel). Found by one web search, not verified on the USPTO register. The logo was drawn for this project. Paper and foley sounds: generated on the owner's paid ElevenLabs subscription, which he confirmed covers them (claim `sound-licence`). The four ready-made tunes (`public/audio/tune-*.mp3`) were generated by the owner with YuE2-3B on his own computer. Its weights are licensed CC BY-NC 4.0, credited in `CREDITS.md`; its authors do not say who owns what it generates. Handsel is free and non-commercial, but the hackathon pays cash prizes. The owner knows this and decided to ship them ("Ship YuE2, credit it", 2026-12-03). Fonts: OFL. The drafting prompt forbids brand names, trademarked characters, lyrics and quotations | The owner decided to keep the name, knowing of the other Handsel ("Keep Handsel", 2026-12-03), and to ship the YuE2 tunes with credit ("Ship YuE2, credit it", 2026-12-03). See "What remains", 3 and 4 |
| Licences followed; substantially our own work (§3) | **Owner decided** (the YuE2 tunes) | `LICENSE` (MIT) and `CREDITS.md`. Every installed package is MIT, ISC, Apache-2.0, BSD, 0BSD, BlueOak, Unlicense, OFL or MPL-2.0 (`lightningcss`, build only). Magic UI's Pointer and theme toggler are adapted under MIT and credited; nothing from Aceternity is copied. The owner directed and reviewed the build (rules: AI-written code counts as your own work then). The four ready-made tunes (`public/audio/tune-*.mp3`) were generated by the owner with YuE2-3B on his own computer. Its weights are licensed CC BY-NC 4.0, credited in `CREDITS.md`; its authors do not say who owns what it generates. Handsel is free and non-commercial, but the hackathon pays cash prizes. The owner knows this and decided to ship them ("Ship YuE2, credit it", 2026-12-03) | The owner decided to ship the tunes with credit. See "What remains", 4 |
| No harmful, offensive, adult or misleading content (§3) | Met | Drafts refuse abusive, sexual, hateful or harmful descriptions and forbid invented facts (`netlify/server/gifts/prompts.ts`). Everything the product says about itself is tracked with claimkeeper (18 claims, no conflicts). The page description no longer promises live watching (claim `one-liner`) | None. Senders' own words and photos go only to their recipient |
| Malware, breaking the law, others' rights (§3) | Met | Uploads accepted only as images or audio by file signature, served with `nosniff`. Ticket links must be https | None |
| Entry in English (§4) | Met | All copy is English. Drafts follow the sender's language, which is their choice | None |
| Code or history on request within 5 business days (§4) | Owner must be ready | Private repo `md-abid-hussain/tear-here`; `LICENSE`, `README.md` now in place | Owner: make the repo public, or be ready to add a collaborator |
| One app per theme; separate project (§5) | Met | One entry, one project | None |
| No production deploys after the deadline until Dec 18 (§6) | To observe | Two production deploys on Dec 3 (`da88317`, then `890213a` with the drafting key), 30 of 300 monthly credits. None more is needed | Any further production deploy only before Mon Dec 7, 11:59pm PT; none after until Dec 18 |
| Team of at most 2, each eligible and agreeing; one Netlify account each (§2) | **Owner must do** | Owner Md Abid Hussain, teammate "xemicron". The teammate's name, email and consent are not recorded anywhere in the repo. Age and country eligibility are not recorded either | Owner: confirm both are eligible, get the teammate's consent, and have the teammate's name and email ready for the form |
| Judging: creativity, use of the primitive, polish (§7) | Ready to be judged | Creativity: a parcel you tear open with your finger, objects you hold. Primitive: the live room, streamed draft and server-held codes. Polish: 848 tests; checked on phone and desktop by the owner on the preview | A 60 to 90 second two-window video (another session is making it). A social preview image would help the link look right when shared |

## Where personal data is collected, and what the person is told

| Data | Where it is collected | What the person is told there | Where it goes |
|---|---|---|---|
| The two names | Make, step 1 | On the last step: "Stored for 30 days so the link works, or delete it any time from Gifts you've sent." | With the gift (Netlify Blobs), 30 days |
| The words about the person, for a draft | The draft box (letter and promises steps) | "Pressing the button sends these words and your names to an outside AI writing service." The last step repeats it when a draft was used | The server, then the drafting service, only on the button |
| Letter, promises, ticket text | Make steps | Last step (above) | With the gift, 30 days |
| Photos | Photos step | "Made smaller here, then kept with the gift for 30 days; whoever opens the gift can see them." | Blobs, 30 days |
| Voice note | Voice step | "Kept with the gift for 30 days; whoever opens the gift can play it." | Blobs, 30 days |
| Ticket code or link | Present step | "with its code hidden until it is scratched or answered" | Server only, until revealed |
| Ticket answer | Present step | "It is kept apart from the gift and never shown." | Server, as a salted hash |
| Reactions and notes | Reply panel (recipient) | "Kept with the gift for 30 days. Anyone with this link can see them." | Room log in Blobs, 30 days |
| Sender's list and code | Gifts you've sent | "Kept in this browser and, under your code, on our server. Gifts are deleted after 30 days, or you can delete everything now." | The browser, and Blobs encrypted under the code, 30 days after last use |
| Browser id (a random id in the browser) | Every gift load, unlock and redeem | Sender, on the wrapping step: "Each browser counts as one person". **Recipient: not told** | Header on requests. On a limited gift, kept as a salted hash for 30 days |
| IP address | Every request to `/api` | **Not told on any page** (README only) | Rate limits in memory only; the server does not log it |

Every number above is read from `GIFT_LIMITS.keepDays` on the page itself.

## What still stands between the project and a valid entry, in order

1. **The production deploy: done.**
   - On the owner's word ("when all done deploy in prod", 2026-12-03), production was deployed from `main` at `da88317`, then again from `890213a` once the drafting key was set: two production deploys, 30 of 300 monthly credits. The latest is the published deploy of `handsel-gift`, live at https://handsel-gift.netlify.app.
   - The pages, the server's health, the tunes, and saving and reading a gift all answered.
   - Judges see the site as it is at its last production deploy before Mon Dec 7, 11:59pm PT (Tue Dec 8, 07:59 UTC). Each production deploy costs 15 of 300 monthly credits.
2. **`TEAR_HERE_ANTHROPIC_KEY` in Netlify: done.**
   - The owner set it himself, as a secret scoped to builds, functions and runtime (he showed the Netlify page). Production was then redeployed from `main` at `890213a`.
   - One real draft requested from `https://handsel-gift.netlify.app/api/gifts/generate` came back streamed, marked `"source":"model"`, and used the details in the description: drafting on the live site uses the model.
   - For anyone checking later: `netlify env:list` does not show secret variables, so it lists only `NODE_VERSION`; that is not evidence the key is missing.
3. **The name.**
   - A pending US trademark application for HANDSEL (class 35) and an existing online gifting business called Handsel turned up in one search.
   - **Decided:** the owner was shown both, and offered a switch to another name. He decided to keep the name, knowing of the other Handsel ("Keep Handsel", 2026-12-03). The USPTO record itself was not checked.
   - The rules forbid using "anyone else's trademarks" without permission.
4. **The tunes.**
   - The four ready-made tunes were made by the owner with YuE2-3B. Its weights are CC BY-NC 4.0, and its authors do not say who owns the output. The app is free and non-commercial, but the hackathon pays cash prizes.
   - **Decided:** the owner was told this and chose to ship them with credit in `CREDITS.md` ("Ship YuE2, credit it", 2026-12-03).
5. **The team.** The teammate's name, email and consent, and both people's eligibility (age, country, one Netlify account each).
6. **Two background uses of data not told on a page**: browser ids (to the recipient) and IP addresses (rate limits).
   - One short line on the landing's "How it's kept safe" would cover both, for example: "Your browser gets a random id, used only to count opens on a limited gift; addresses are used only to stop abuse."
   - This is new wording, so it is for the owner to approve.
7. **The Netlify project's name: done.** The owner asked for `handsel`, which is taken on Netlify by someone else, and chose `handsel-gift` ("Use handsel-gift", 2026-12-03). The live address is https://handsel-gift.netlify.app; the project id is unchanged. The old name `under-wraps-889` and its address no longer exist; draft deploys are at `https://handsel-preview--handsel-gift.netlify.app`.
8. **The demo video** (another session) and the submission text below.
9. **A social preview image** (`og:image`). Today a shared link shows a text card only. Optional.
10. **The repository:** public or ready to share within 5 business days if asked.
11. After the deadline: **no production deploys until Dec 18.**

## Submission text, drafted

**Live Netlify site URL:**

> https://handsel-gift.netlify.app

The answers here are kept true to the registered claims (`one-liner`, `hosted`, `who-opens`, `delete`, `sender-code`, `ticket-hidden`).

**One-line description** (146 characters):

> Pack a small box for one person: a letter, photos, your voice, promises and a real present. Send one link; they untie the ribbon and tear it open.

**How does your app use the primitive?**

> Everything under /api is one long-lived Netlify Server process. It holds a WebSocket room per gift: when the recipient opens it, redeems a promise, reveals the present or sends a reaction or note, the sender's page sees it as it happens, and the room's log is kept in Netlify Blobs so replies replay later. It streams the optional draft step by step from one request. It keeps ticket codes and links on the server until the foil is scratched or the question answered, checking answers against salted hashes with limited tries. It enforces the time lock, the optional limit of the first 1, 2, 3, 5 or 10 browsers, and delete by the sender's key, which removes the gift, its photos, voice note and replies. It stores each sender's list encrypted under their four-word code. On shutdown it saves every room and tells pages to reconnect.
