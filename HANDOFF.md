# Handoff — Tear Here

Written Thu Dec 3 2026, 09:25 UTC, by the lead session, whose context was full. A new lead session takes over from here. Nothing in the old conversation is needed if you read these three files, in this order:

1. **This file**: where things stand right now and what to do first.
2. **`PLAN.md`**: the product, every flow with its inputs and outputs, the server API, the code map, decisions, and the ordered list of what is next (section 12).
3. **`docs/requirements-audit.md`**: the hackathon rules checked against the project, with sources.

---

## 0. Update, Thu Dec 3 afternoon (second lead). Read this before section 3

- **Pull request 2 is merged** (landing round 2, the recipient's hand-over, packing in the make flow). `main` is at `9a56904`, the main folder is pulled, types are clean and 645 tests pass. Steps 1 to 4 of "What to do first" below are done. Step 5 (re-verify the opening and the send step in a browser) is **not** done yet.
- **The landing session** is finishing its frame sheets in its own worktree (port 5314). Nothing of it is unmerged.
- **Group 1 is briefed.** All six problems in section 5 were still open in the code and went to three sessions that share the main folder:
  - `interaction-polish` (`src/make/**`): a new export `startReplyGift({ to, from })` in `src/make/index.ts`, focus in the promises and voice steps, the countdown and "Draft it again" copy, the repeated sign-off name, privacy lines on the photos, voice and last steps.
  - `make-flow` (`src/views/**` except `Landing.tsx`, `src/App.tsx`, `src/ui/*.tsx`, small edits in `src/parcel/ParcelStage.tsx` and `src/parcel3d/Parcel3D.tsx`): the wrap-back call, focus on the recipient's page, tap targets, the "no gift here" notices, privacy wording in the reply panel.
  - `gift-server` (`netlify/server/gifts/**`): letter length, no invented facts, the sign-off, the model label in `try-generate.ts`.
- **Their notes do not come back to the lead**, and an idle notice cannot be subscribed to. Check them with `list_sessions` and `list_events`, then verify in a browser, run the tests, and commit their paths.
- **Chosen without asking the owner:** the sender's page keeps the same id as the gift link, and the reply panel says so, instead of giving the sender's page its own secret.
- **Open with the owner:** the sender's page still shows "is opening it now" while the ribbon is pulled (`src/views/GiverView.tsx`), against the decision in section 7. Left as it is until he says.
- **The second lead session works from the worktree** `.claude/worktrees/handoff-docs-review-f2c310` (branch `claude/handoff-docs-review-f2c310`), so it cannot edit files in the main folder; this update to the two documents is on that branch and lands through a pull request. The dev server on port 5273 was not running when this was written.

---

## 1. What this is, in five lines

- **Tear Here**: one person packs a small box (letter, photos, voice note, promise coupons, a ticket carrying a real present as a code or link), sends one link, and the other person unwraps a 3D parcel by pulling the ribbon and tearing the paper.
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
- Nothing has been deployed to production. No Netlify credits spent. One draft (preview) deploy was made on Dec 3 only to prove Netlify Server works on the account.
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

## 5. Known problems, not yet assigned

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
- Light markup in the letter; a "gifts you've sent" list kept in the browser; more object types (waiting on the owner to say which).
- First preview deploy, then a production deploy by Dec 5 or 6 with `TEAR_HERE_ANTHROPIC_KEY` set in Netlify first. Both need the owner's go-ahead. Then rename the Netlify project (`under-wraps-889` → `tear-here` if free), record a 60 to 90 second two-window video, submit.

## 7. Decisions already made — do not reopen

- A gift you open alone; no live unwrapping party, no live watching, no tear progress on the sender's page. The sender's page shows pending or opened, and what comes back.
- No login or accounts. The link is the key.
- Drafting on the owner's Anthropic key, Claude Haiku 5.5 at low effort, optional for the sender. Not Netlify's AI Gateway, not Agent Runners.
- One featured primitive (Netlify Server) is enough.
- Tambo and agent-native are not used.
- Music-box object retired; the tune plays when the lid lifts. Tearing plays a rip sound.
- The make flow is separate steps.
- Tear strokes are not sent to the server (no replay).
- Magic UI code may be adapted with credit; Aceternity's is not copied, only its ideas.

## 8. Waiting on the owner

- Which extra gift types he wants, if any.
- Whether his ElevenLabs plan allows the 11 generated sounds in a public project.
- His teammate's email for the submission form, and the teammate's consent.
- His own run through the app in his browser, including recording a voice note (never tested with a real microphone).
- Go-ahead for the first preview deploy and the production deploy.

## 9. Running and testing locally

- Start: the preview config `tear-here` in `.claude/launch.json` runs `netlify dev`. Open **`http://localhost:5273`**. Vite serves the app there and forwards `/api` (including WebSockets) to the Netlify Server process on port 8888. Do not open 8888 directly: locally the server answers every path there.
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
- Project `under-wraps-889`, id `1bcecb2a-07ba-4449-a8d7-a8772cfa75c3`, linked to this folder.
- On Dec 3, at the owner's request, the 12 other projects on the team were disabled with `netlify api disableSite` to save credits. They are not deleted. Re-enable one only if he asks (`netlify api enableSite --data '{"site_id":"…"}'`).
- Server environment variables are fixed at deploy time, so the key must be set in Netlify before the deploy that should use it. The owner sets it himself; do not handle the key.

## 11. Things that went wrong before, so they do not again

- Rough UI reached the owner's screen before it was polished, and he was angry. Look at your own work in the browser first.
- The lead did sessions' work itself; the owner stopped it.
- Sender and recipient in one browser knocked each other off the live room (same client id). Fixed in the hub (one seat per role). Any change to `src/live` or `hub.ts` must keep the two-tab check passing.
- A heredoc mixing `python` and `node` hung a shell command. Use plain `node -` heredocs or the Edit tool.
- Sessions' completion notes only go to the session that started them.
