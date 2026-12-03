# Handoff — Handsel (formerly Tear Here)

Written Thu Dec 3 2026, 09:25 UTC, by the lead session, whose context was full. A new lead session takes over from here. Nothing in the old conversation is needed if you read these three files, in this order:

1. **This file** (`docs/HANDOFF.md`; it and `PLAN.md` lived at the project root until Dec 3): where things stand right now and what to do first.
2. **`docs/PLAN.md`**: the product, every flow with its inputs and outputs, the server API, the code map, decisions, and the ordered list of what is next (section 12).
3. **`docs/requirements-audit.md`**: the hackathon rules checked against the project, with sources.

---

## Now (Thu Dec 3, evening). Read this first

- Production is live at **https://handsel-gift.netlify.app**, deployed from `main` at `da88317` on the owner's word (Dec 3). The owner then set `TEAR_HERE_ANTHROPIC_KEY` in Netlify as a secret, production was redeployed from `890213a`, and a real draft on the live site came from the model. Two production deploys so far (30 of 300 credits); none between Mon Dec 7, 11:59pm PT and Dec 18. `netlify env:list` does not show secret variables, so it lists only `NODE_VERSION`; that is not evidence the key is missing.
- When this section was first written, `main` was at `98a539a` (pull request 24): types clean, 852 tests pass.
- The app is now called **Handsel**, tagline "a little something" (owner, Dec 3). Storage keys, request headers, environment variables and the repository keep the old name on purpose (pull request 24 lists them). The Netlify project, which that list also named, was since renamed `handsel-gift` (`handsel` is taken on Netlify).
- Built since the 3:30 pm update below: confetti and share buttons; one reaction per person, replayed each time the sender opens their page; delete at any time (a gift, its photos, voice note and replies) and "Delete everything now"; an optional open limit (the first 1, 2, 3, 5 or 10 browsers); Gifts you've sent (`/sent`) with a four-word code that brings the list back on another device; storage cut to 30 days; short privacy lines; drafts at high effort for the writing (about 19 s); a new look for the paper, tables and make flow; the logo. `PLAN.md` sections 11, 12 and 14 have the detail.
- `docs/final-check.md` (Dec 3, evening) checks the product against the hackathon rules and lists, in order, what still stands between it and a valid entry, with the submission text drafted.
- Product claims (name, tagline, keep days, who can open, delete, code, AI wording, limits) are tracked with claimkeeper in `.claims/`; run `claims_check` after changing what the product says about itself.
- Decided by the owner (Dec 3, evening): the sender's page says only "hasn't opened it yet" or "opened it"; "is opening it now" is gone. The open limit offers 1, 2, 3, 5 or 10. The page description no longer says "be there when they tear it open". The sender's page offers "delete this gift"; "Delete everything" is only on Gifts you've sent. The reply panel says "browser".

## 0. Update, Thu Dec 3, 3:30 pm local (second lead). Kept for history

**State**
- `main` is at `7d81817`, pushed, and the main folder is on it with nothing uncommitted. Types are clean and 693 tests pass. Nothing has been deployed.
- **Pull request 2 is merged** (landing round 2, the recipient's hand-over, packing in the make flow). Steps 1 to 5 of "What to do first" below are done.
- **Group 1 is done and merged**: all six problems in section 5, in two commits (`74c57f0`, `7d81817`).
  - Wrap a gift back carries the names: `startReplyGift({ to, from })` in `src/make/reply.ts`, called from `src/views/OpenView.tsx`. An unsent box with something in it is left alone.
  - Focus: "Pull the ribbon" shows above the canvas when focused; focus moves to the first object when the box opens, with a screen-reader announcement; the make steps keep focus when lines, photos and tickets are added or removed.
  - Tap areas of 44 px on the logo, the sound switch, "Open it for me", reactions and the share buttons (`TAP_AREA` in `src/ui/Shell.tsx`).
  - Copy: no countdown promised; "Draft it again" only after a draft, with a "Replace it" / "Keep mine" question before typed words are replaced; two versions of the "no gift here" notice.
  - Privacy wording on the photos step, the voice step, the last step and the reply panel. The sender's page keeps the same id as the gift link and the pages say so (the lead chose this over a separate secret; the owner was told).
  - Drafts: the letter is asked for in 40 to 70 words and asked for again rather than cut; rules against inventing or hinting at facts; the sign-off carries no name; `signoffLines` drops the name line when the sign-off already names the sender.
- **Checked by the lead in a browser** after those merges: opening a fresh gift by keyboard and by "Open it for me", wrap a gift back, the privacy lines, the whole make flow with a typed letter, the packing animation, arrival on the sender's page. Not re-checked by the lead: a real drafted letter, the "no gift here" notices (the server was restarting at that moment).

**Sessions**
- The owner asked for every sub-session to be stopped at 3:25 pm, and they were. None is running.
- Two new sessions were started by this lead at 3:20 pm, each in its own worktree cut from `74c57f0`, Opus 5.5 at high effort. Both were stopped after a few minutes and are waiting to be told to carry on; their notes do come back to this lead.
  - `open-and-share` (`local_009b31a2-0115-484b-aec7-cde8fabcc889`, branch `claude/open-and-share-4c2b5e`): confetti when the box opens and share buttons on the sender's page (PLAN 12 C). It has an uncommitted `src/ui/confetti.ts`, a dev server on port 5315, and a local change to `.claude/launch.json` hidden with `--skip-worktree` that must be undone before its branch is merged.
  - `flow-check` (`local_c14c706e-9ad6-4b2b-be41-e4a0f2fcda1d`, branch `claude/flow-check-be0a9e`): the whole flow with real photos at desktop and phone size, findings in `docs/flow-check.md`, no code changes (PLAN 12 B). Barely started.
- The sessions in section 4 were started by the first lead: their notes do not come back here. Check them with `list_sessions` and `list_events`. A message queued for a working session runs after it is stopped, so stop it a second time.
- The landing session has nothing unmerged. Still open on its side: the landing page's own header has small tap targets at 375 px (logo, "Open it for me", sound switch in `src/views/Landing.tsx`).

**Open with the owner**
- Whether to carry on the two stopped sessions.
- Known limit he may care about: a first name that is also an ordinary word ("Hope", "Will") is taken as the name when it appears in a sign-off.

**Practical**
- The second lead session works from the worktree `.claude/worktrees/handoff-docs-review-f2c310`. It cannot edit files in the main folder, so document updates are made on its branch and land through a pull request; it commits the shared-folder sessions' work with `git -C` on the main folder.
- The main folder's dev server is up on port 5273. While a server session is mid-edit the server can fail to load and every `/api` call returns an error; check `/api/health` before blaming the page.
- Small copy slip seen on the look-over step: the line under "In the box" starts with a lower-case letter ("a letter. Sam Lee pulls the ribbon…").

---

## 1. What this is, in five lines

- **Handsel** ("a little something"; called Tear Here until Dec 3): one person packs a small box (letter, photos, voice note, promise coupons, a ticket carrying a real present as a code or link), sends one link, and the other person unwraps a 3D parcel by pulling the ribbon and tearing the paper.
- **Why:** an entry for Netlify Unwrapped 2026, week 1, theme *gifting*, primitive *Netlify Server*.
- **Deadline:** Mon Dec 7 2026, 11:59pm PT (Tue Dec 8, 07:59 UTC). No production deploys from then until Dec 18. A production deploy must exist before the deadline or the entry does not qualify.
- **Owner:** Md Abid Hussain (GitHub `md-abid-hussain`). Teammate "xemicron".
- **Repo:** `github.com/md-abid-hussain/tear-here` (private), branch `main`.

## 2. How the owner wants this run

These are his words and corrections from Dec 3. Follow them.

- **Sub-sessions build; the lead coordinates.** He asked for Opus 5.5 at high, extra-high or max effort for build sessions, and once for Fable at medium. When the lead started doing a session's job he said "you don't do that, let the subsession handle what it's supposed to handle". The lead writes briefs, checks the rules are still met, verifies in a real browser, and commits.
- **Background subagents are for verification only.** Work must be visible as sessions he can open.
- **End to end first, polish after.** Then UI improvement, then the rest.
- **Commit before starting anything new.** Only the lead runs git.
- **Worktrees:** a new session gets its own worktree and branch. Its work lands through a pull request merged on GitHub, then the main folder is pulled. He said "just merge PR on repo, everyone on same commit". Before reusing an idle worktree session, bring its branch up to `main`.
- **No deploys without his go-ahead.** Test locally and let him verify first.
- **Cost:** free on Netlify if possible, never above the 9 dollar plan. Drafting stays on his own Anthropic key.
- **He messages sub-sessions directly sometimes.** Read their transcripts (`list_events`) to stay in sync.
- **Never ask him to paste a key in chat.** Keys live in `.env`.
- **He is direct about quality.** Show him real UI in the browser pane, not descriptions, and do not show rough work as if it were finished.
- **He writes fast and loosely.** Read for intent, and when the last sentence contradicts the first, the last one usually wins (for example "do X … or leave it, first validate the flow").
- **Usage:** he first said stop at 95% of the weekly limit, then "no need to hold back, just use properly". Use what the work needs.

## 3. State at handoff

- `main` is at `83338ab`, pushed, nothing uncommitted. Types clean, 637 tests pass.
- At that time nothing had been deployed to production and no Netlify credits were spent; one draft (preview) deploy had been made only to prove Netlify Server works on the account. Production went live later on Dec 3 (see "Now").
- The app works end to end locally. The lead verified in a real browser: make a gift through all eight steps (real drafted letter, photo upload, promises, question-locked ticket), save, open it (3D opening, real objects), ticket lock, coupon redemption, reaction and note, and the sender's page updating live with both pages open in one browser.
- A separate verification pass confirmed the time lock, voice-note playback, refresh and back button, every screen at phone size, and edge cases.

### One session is still running

**`landing-page`** — id `local_e22b7232-75aa-434b-889f-445851feefb9`, Opus 5.5 at high effort, in its own worktree `.claude/worktrees/landing-page-b2aeb2`, branch `claude/landing-page-b2aeb2`. Its dev server is on **port 5314** and proxies `/api` to the main server.

Its round-2 brief, in the order given:
1. Landing fixes: text sheet covering the parcel near the start, clipped gift tag, closing headline over the parcel, use-case notes covering the box, the sample letter appearing three times in the page text.
2. Recipient's page: the items that rise from the box drawn from the real gift; no empty moment before the contents; first objects brought up under the box.
3. Packing animation when the sender presses "Wrap and get the link"; live 3D parcel on the wrapping step if cheap.
4. **Owner's additions, sent later:** on phones the box stays pinned at the top and the text scrolls beneath; a header that stays put with a compact "Make a gift".
5. **Owner's latest instruction:** frame sheets of the whole scroll on laptop (1440×900, 1280×720), tablet (768×1024, 1024×768) and phone (375×812, 414×896, 360×740), written-down collisions, fixes, and a recheck. It was asked to report the paths of the final contact sheets.

At handoff its branch had four commits beyond `main` (landing composition, recipient hand-over, packing plus live 3D on the wrapping step, phone layout plus header). Items 1 to 4 appear to be done from the commit messages; item 5 was still queued. **None of this has been looked at by the lead.**

**Important:** that session was started by the old lead, so its completion note goes to the old session, not to you. Check it yourself: `list_sessions`, then `list_events` on its id for its final report.

### What to do first

1. Read the landing session's final report. If it is still working, let it finish.
2. Look at its work at `http://localhost:5314` in the browser pane (desktop and phone sizes), and at its contact sheets. Judge it critically: the owner will.
3. In the main folder: trial-merge its branch (`git merge --no-commit --no-ff claude/landing-page-b2aeb2`), run `npx tsc --noEmit` and `npx vitest run`, then `git merge --abort`.
4. If clean: push the branch, open a pull request, merge it on GitHub, `git pull --ff-only origin main`. Tell the owner. (He approved this flow; still tell him what went in.)
5. Re-verify the recipient's opening and the make flow's send step on `http://localhost:5273`, since both changed.
6. Then take `PLAN.md` section 12 in order, starting with the known problems below.

## 4. Sessions

All were started by the old lead. You can message any of them by id with `SendMessage`; each keeps its context.

| Name | Id | Model | Owns | State |
|---|---|---|---|---|
| landing-page | `local_e22b7232-75aa-434b-889f-445851feefb9` | Opus 5.5, high | Worktree. This round: `src/landing/**`, `src/views/**`, `src/parcel3d/**`, `src/parcel/**`, packing in `src/make/**` | **Working** |
| gift-server | `local_e36e3212-ec3b-4a63-9840-ede0596c4169` | Opus 5.5, extra-high | `netlify/server/**`, `src/live/**`, their tests | Idle |
| gift-objects | `local_83d93adf-b586-494a-b3b5-fa91615d85b4` | Opus 5.5, extra-high | `src/gift/objects/**`, `tests/gift-objects/**` | Idle |
| interaction-polish | `local_701c9cb6-c87f-4def-8a91-8d18f306f891` | Fable 5.2, medium | `src/make/**`, `src/ui/effects/**`, their tests | Idle |
| make-flow | `local_f9c6121a-6942-4b2f-a7e0-0a4ccf466919` | Opus 5.5, extra-high | Did the join: `src/views/**`, `src/gift/api.ts`, `src/ui/*.tsx` | Idle |
| sound-design | `local_526c9b9a-cad8-42d7-8cfd-fa4889cc208d` | Opus 5.5, extra-high | `src/audio/**`, `public/audio/**` | Idle, finished |
| requirements-audit | `local_fa10aa55-a5b5-4270-86b7-63ab63386b56` | Opus 5.5, high | Read-only; wrote `docs/requirements-audit.md` | Idle, finished |

The five that share the main folder (all but landing-page) each edit only their own paths and run no git commands. Two sessions must never own the same files at the same time. `src/make/**` and `src/views/**` are currently lent to the landing session: do not brief another session on them until its branch is merged.

## 5. Known problems found before noon (all fixed Dec 3, see section 0)

From the verification pass and the audit. Suggested owner in brackets.

1. **"Wrap a gift back" opens an empty tag.** `src/views/OpenView.tsx` calls `navigate(paths.make)` and passes nothing; the make flow should start with For = the sender and From = the recipient. [views and make: after the landing branch merges]
2. **Keyboard focus is lost.** The hidden "Pull the ribbon" button sits under the 3D canvas so focus is invisible; focus falls to the page body after opening the parcel, after adding the fourth promise, after removing a promise, and after a refused recording; "Add a promise" does not focus the new line. [parcel3d/views, and make]
3. **Small tap targets on phones:** "Open it for me" (about 90 by 20 px) and the logo link. [views/ui]
4. **Copy mismatches:** the wrapping step promises a countdown the recipient never sees; "Draft it again" shows when nothing was drafted; the sign-off can repeat the sender's name; the "no gift at this address" page tells a sender to "ask whoever sent it". [make, views]
5. **Draft quality:** a test letter ran over its length limit and was cut, and it invented a detail not in the description (it implied the sender's mother had died). Fix the prompt in `netlify/server/gifts/prompts.ts` and test with several descriptions. Also `netlify/server/gifts/dev/try-generate.ts` prints the wrong default model name. [gift-server]
6. **Privacy wording** must appear where data is collected: the photos step, the voice step, the reply panel; and say who can see the sender's page. Required by the rules. [make, views]

## 6. What is next after those

`PLAN.md` section 12 has the full ordered list. In short:

- Validate the whole workflow again with real sample photos (skip audio), with a full screenshot check at desktop and phone size.
- Confetti when the box opens; share buttons on the sender's page (WhatsApp, email, the phone's share sheet, copy link).
- Look and feel: better use of big and small screens, better background and gift wrap, another look at the tearing animation, and the rest of the components the owner shared (confetti, text animate, direction-aware pickers, photo swap for the photo stack, pixel image, meteors in the midnight backdrop).
- Light markup in the letter; more object types (waiting on the owner to say which). (Gifts you've sent, confetti and share buttons are done.)
- Done Dec 3: a preview deploy, the Netlify project renamed `handsel-gift`, and a production deploy from `da88317`, live at https://handsel-gift.netlify.app. Then the owner set `TEAR_HERE_ANTHROPIC_KEY` in Netlify and production was redeployed from `890213a`. Still to do: record a 60 to 90 second two-window video; submit.

## 7. Decisions already made — do not reopen

- A gift you open alone; no live unwrapping party, no live watching, no tear progress on the sender's page. The sender's page shows pending or opened, and what comes back.
- No login or accounts. The link is the key. A sender's gifts are listed in their browser (`/sent`), and a four-word code made on the first gift brings the list back on another device.
- A sender can delete a gift, its photos and voice note and everything that came back, at any time; "Delete everything now" on Gifts you've sent deletes them all and forgets the code.
- Gifts, replies and sender lists are kept 30 days (`GIFT_LIMITS.keepDays`).
- Anyone with the link can open a gift, unless the sender lets in only the first 1, 2, 3, 5 or 10 browsers (optional, off by default).
- One reaction per person; replies replay each time the sender opens their page.
- Privacy and storage wording is short, one sentence where possible. Pages say the draft's words go to "an outside AI writing service", only when the sender presses the button, and never name the company or model.
- Drafting on the owner's Anthropic key, Claude Haiku 5.5, optional for the sender: high effort for the brief and the writing, low for the tune, about 19 seconds a draft. Not Netlify's AI Gateway, not Agent Runners.
- One featured primitive (Netlify Server) is enough.
- Tambo and agent-native are not used.
- Music-box object retired; the tune plays when the lid lifts. Tearing plays a rip sound.
- The make flow is separate steps.
- Tear strokes are not sent to the server (no replay).
- Magic UI code may be adapted with credit; Aceternity's is not copied, only its ideas.

## 8. Waiting on the owner

- Which extra gift types he wants, if any.
- His teammate's email for the submission form, and the teammate's consent.
- His own run through the app in his browser, including recording a voice note (never tested with a real microphone).
- Whether the repository goes public, and approval of the one-line addition about browser ids and IP addresses (`docs/final-check.md`, "What remains", 6).

## 9. Running and testing locally

- Start: the preview config `tear-here` in `.claude/launch.json` runs `netlify dev`. Open **`http://localhost:5273`**. Vite serves the app there and forwards `/api` (including WebSockets) to the Netlify Server process on port 8898. Do not open 8898 directly: locally the server answers every path there.
- Port **5173 belongs to another project** on this machine (medvault). Do not touch it.
- `.env` (not in git) holds `TEAR_HERE_ANTHROPIC_KEY`. Each "Draft it for me" costs the owner about a tenth of a cent; do not spam it.
- `npx vitest run` and `npx tsc --noEmit` from the project root.
- Server-loaded files run under Node's type stripping locally: relative imports need `.ts`, and only erasable TypeScript syntax (no enum, no parameter properties).
- The owner sometimes stops the preview server or hides the browser pane. If `localhost:5273` does not answer, start the preview again. **A hidden pane freezes animation**: the 3D scene will look stuck and screenshots time out. Show the pane (`show_pane` with `preview`) before judging any animation, and judge end states, not timing.
- Useful tricks when driving the app with browser tools:
  - "Open it for me" unwraps without dragging.
  - Objects on the table must be picked up first (click the object); their controls are in the picked-up view.
  - To test a photo upload, set a generated `File` on the file input through a `DataTransfer` and dispatch `change`.
  - To make a gift without the UI, `POST /api/gifts` (shape in `shared/gift.ts`); a ticket with a question lock needs `answers[ticketId]`.
  - Use the mobile viewport preset for phone checks and reset it afterwards.
- Test gifts left in local storage (harmless): `drrcqc5cp2`, `rr4wm78xgq`, `xdgx5cn62a`, `2npmbzntr7`, `q4kj3av7k5`, `a36bbme6m2`, `jpym7anqx8`, `ry5hmhkqjm`.

## 10. Netlify account facts

- Team `md-abid-hussain`, credit-based Free plan: 300 credits a month, site paused when they run out. A production deploy costs 15; previews are free; bandwidth 20 per GB; requests 2 per 10,000. Netlify Server is free during Early Access.
- Project `handsel-gift`, id `1bcecb2a-07ba-4449-a8d7-a8772cfa75c3`, linked to this folder. Renamed from `under-wraps-889` on Dec 3 (`handsel` is taken on Netlify). Live at https://handsel-gift.netlify.app, production deployed from `main` at `da88317` on Dec 3, then again from `890213a` with `TEAR_HERE_ANTHROPIC_KEY` set (a secret, which `netlify env:list` does not show); draft deploys at `https://handsel-preview--handsel-gift.netlify.app`.
- On Dec 3, at the owner's request, the 12 other projects on the team were disabled with `netlify api disableSite` to save credits. They are not deleted. Re-enable one only if he asks (`netlify api enableSite --data '{"site_id":"…"}'`).
- Server environment variables are fixed at deploy time, so the key must be set in Netlify before the deploy that should use it. The owner sets it himself; do not handle the key.

## 11. Things that went wrong before, so they do not again

- Rough UI reached the owner's screen before it was polished, and he was angry. Look at your own work in the browser first.
- The lead did sessions' work itself; the owner stopped it.
- Sender and recipient in one browser knocked each other off the live room (same client id). Fixed in the hub (one seat per role). Any change to `src/live` or `hub.ts` must keep the two-tab check passing.
- A heredoc mixing `python` and `node` hung a shell command. Use plain `node -` heredocs or the Edit tool.
- Sessions' completion notes only go to the session that started them.
