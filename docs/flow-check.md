# Flow check — Handsel (then Tear Here), end to end (Dec 3 2026)

> **Snapshot.** This describes the app as of the afternoon of Dec 3 2026, before the fixes it led to. Since then its findings were worked through (pull requests 11 to 22), the app was renamed Handsel, and delete, the open limit, Gifts you've sent with a sender code, and 30-day storage were added. `PLAN.md` has the current state.

Checker session `flow-check`, against `http://localhost:5273` (main folder). Started on `74c57f0`; from 15:39 the server ran `7d81817`, from ~15:51 `43d3b4e`. No source changed. The dev server was down twice during the run (≈15:50–15:51 and from ≈15:56), restarted by other sessions.

Status: **complete** (16:15). Run at 1440×900 and 375×812, with checks at 360×740 and 768×1024.

Photos used (real photographs, CC0 on Wikimedia Commons, kept in the scratch folder, not committed):
- `Portrait_of_a_labrador_retriever.jpg`: 6240×4160 landscape, 10.7 MB (the large file).
- `Coast_and_beach_landscape_in_U.S.jpg`: 1920×1280 landscape, 0.8 MB.
- `Birthday_cake..red.jpg`: 3120×4160 portrait phone photo, 3.3 MB.
- `A_heartfelt_laugh_and_an_innocent_invitation.jpg`: 1024×1536 portrait, people, 0.3 MB.

In the browser they were fetched from `upload.wikimedia.org` inside the page and set on the file input through a `DataTransfer`.

## Problems, ranked

No blockers found: every flow completes. Screenshot names below are in the screenshots folder (end of file).

| # | Severity | Page / step | Size | What is wrong | How to reproduce | Likely file |
|---|---|---|---|---|---|---|
| 1 | Should fix | Make, "Wrap and get the link" | 1440 | The packing animation is cut off: the page jumps to the sender's page while the things are still dropping into the open box; the lid, paper, ribbon and tag never show. | Make any gift, press "Wrap and get the link" in a foreground tab, watch (`58-packing-*.jpg`). | `src/make/StepsFinish.tsx` (`PACK_LIMIT_MS = 4200`) vs `src/parcel3d/PackingTable.tsx` (`PACK_SPEED`) |
| 2 | Should fix | Sender's page, before opening | all | "Copy gift link" does nothing visible when the clipboard refuses, and the link is never printed on the page, so the sender may have no way to get it. | Open `/w/<id>` where clipboard is blocked (the app's browser pane, some in-app browsers); press Copy. | `src/ui/SharePanel.tsx:30-38` |
| 3 | Should fix | Any page change | all | A page whose code fails to load leaves a totally blank screen, no message or retry. Will hit people holding a page open across a deploy. | With the server stopped, press "Wrap a gift back" on an open gift (`/make` stays blank; console: "Failed to fetch dynamically imported module"). | `src/App.tsx:7-10` (lazy routes, no error boundary) |
| 4 | Should fix | Opening, end of tear | 1440 | A black rectangle shows in the torn top as the paper comes away, and a small dark lump stays in the bottom of the empty glowing box afterwards. Looks like a glitch. | Open a fresh gift by tearing; look inside the box (`33-…black-hole`, `35-open-dark-lump-in-box.png`). Not present after a reload. | `src/parcel3d/scene.ts` (items rising / box interior) |
| 5 | Should fix | Photos in hand | all | Every photo is cropped square (`object-fit: cover`); portraits lose a third of their height, landscapes a third of their width, and there is no way to see the whole photo. Shown only ~360–400 px wide at 1440. | Put a 2:3 portrait in a gift, open it, pick up the photos (`40-open-photos-3-portrait-cropped-1440.jpg`). | `src/gift/objects/` (photos) |
| 6 | Should fix | Make, step 5 Promises | all | The heading field shows "A few promises" as a placeholder that looks like a default, but Next refuses with a small pale-pink "Give the promises a heading" on the red band. | Type promises, leave the heading, press Next (`19-…heading-required`). | `src/make/` (promises step) |
| 7 | Should fix | Make steps, look-over, sender's page | 1440 | Wide screens are poorly used: steps 1/4/6 are a narrow centred column while 2/3/5/7 hug the left, so content jumps sideways between steps; photos, look-over and sender's page leave 40–60 % of the width empty; the live 3D parcel on the wrapping step is a ~250 px box with its own lighter rectangle. | Walk the make flow at 1440×900 (`10-`, `11-`, `13-`, `23-`, `25-`, `27-`). | `src/make/*`, `src/views/GiverView.tsx`, `src/make/StepsFinish.tsx` |
| 8 | Should fix | Recipient, coupons and note | all | Keyboard focus falls to `<body>` after pressing Redeem and after "Send note". | Tab to Redeem or Send note, press Enter, then Tab. | `src/gift/objects/` (coupons), `src/views/OpenView.tsx` (reply panel) |
| 9 | Should fix | Draft quality | — | The drafted letter added a feeling the sender did not give ("got me through plenty of things I never say out loud"), and the promises heading came back as "Sam's Toast-Saving Promises" (reads as Sam's promises; odd title case). Length was fine (64 words, not cut). | Draft for Sam with the description in the notes below. | `netlify/server/gifts/prompts.ts` |
| 10 | Should fix | Recipient, after the ribbon | 375 | The tag slides to the right edge and is cut off ("for Ami… / from Sa…") for the rest of the tear and the opening. | Open a gift at 375×812, pull the ribbon (`91-open-ribbon-off-tag-clipped-375.jpg`). | `src/parcel3d/scene.ts` (tag position / camera framing on narrow screens) |
| 11 | Should fix | Recipient, tearing | 375 | Tearing is slow on a phone: each finger-length drag tears a short strip; 11 strokes left the top about a third torn and still closed (about 7 at 1440). | Tear by hand at 375×812 (`92-open-tearing-11-strokes-375.jpg`). | `src/tear/` (strip length / ~42 % threshold) |
| 12 | Small | Opening, 1440×900 | 1440 | After the box opens only the letter and half the photos are in view; nothing hints that the rest is below. | Open a gift at 1440×900. | `src/views/OpenView.tsx` |
| 13 | Small | Make, step 1 | all | Character count on the tag ("3 / 24") is tiny and faint brown on brown. | Type a name. | `src/make/` |
| 14 | Small | Make, step 3 Photos | all | At 4 of 4 the button still reads "Add more" (dimmed); captions all share the accessible name "Write a line on it"; portrait photos are cropped to landscape in the make step too. | Add 4 photos. | `src/make/` (photos step) |
| 15 | Small | Make, wrapping | all | Until a ribbon is picked by hand, changing the paper silently changes the ribbon. Navy ribbon swatch nearly invisible on Midnight. | Pick Candy stripes before any ribbon. | `src/make/` (wrap step) |
| 16 | Small | Look-over | all | The letter preview stops after the first paragraph with no fade or "…". | Write a two-paragraph letter. | `src/make/StepsFinish.tsx` |
| 17 | Small | Coupons | all | The "Redeemed" stamp covers the coupon's words; header says "Tear one off" but the button says "Redeem". | Redeem a coupon (`43-…`). | `src/gift/objects/` (coupons) |
| 18 | Small | Reply panel | all | Reactions give no "sent" text and nothing is announced to screen readers; after a reload the recipient no longer sees the note they sent. | Press Love; reload. | `src/views/OpenView.tsx` |
| 19 | Small | Sender's page | all | No times on activity entries; reaction names look like buttons but do nothing; on arrival focus is on `<body>`; page uses Evergreen whatever table was chosen. | Open `/w/<id>`. | `src/views/GiverView.tsx` |
| 20 | Small | Draft failure copy | all | When the server cannot be reached at all, the message says "The connection dropped before the draft was finished" (it never started). | Press Draft with the server stopped. | `src/make/` (draft) |
| 21 | Small | Draft wait | all | For ~5 s after "Replace it" the letter sheet is empty apart from a pen icon. | Press Draft. | `src/make/` (letter step) |
| 22 | Small | Time lock copy, unknown path | all | Locked page says "Thursday, December 3 at 3:56 PM" on the day itself (could be "today at"); any unknown path (`/something-else`) says "no gift at this address … ask whoever sent it". | Visit those. | `src/views/OpenView.tsx`, `src/App.tsx` |
| 23 | Small | Photos in hand | all | Left/Right arrow keys don't flip photos; at 4 of 4 "Next" is dimmed but not disabled. | Pick up photos, press →. | `src/gift/objects/` (photos) |
| 24 | Small | 360 px header | 360 | "Sound on" text is 4 px wider than its pill. | 360×740, any page. | `src/ui/` (header) |
| 25 | Small | Make, photos | 375 | Earlier / Later / Remove under each print are 38–55 × 41 px with no extended hit area (under 44 px). | Add photos at 375. | `src/make/` (photos step) |
| 26 | Small | Letter step vs letter received | all | An empty sign-off shows a grey script "Love," placeholder on the letter step, so the sender sees "Love, Sam", but the recipient's letter ends with just "Sam". | Leave the sign-off empty, compare the letter step with the opened letter. | `src/make/` (letter step) |

Totals: **0 blockers, 11 should fix, 15 small.**

### Notes, in the order checked

- Make step 1, 1440: the form is a ~420 px column starting left of centre; the right 60% of the window is empty felt, and the Next button in the bottom bar sits under the empty area, not under the column (`10-make1-names-1440.jpg`).
- Make step 1: the "3 / 24" character count on the tag is tiny and very faint brown on brown.
- Make steps, 1440: step 1's column starts at x≈400 px, steps 2 and 3 start at x≈220 px: the content jumps sideways between step 1 and step 2. A scrollbar appearing when the letter grows also nudges the whole page ~8 px.
- Photos, 1440: the prints sit in a two-wide grid on the left half; the right ~45% of the window is empty felt on every photo state (`13-make3-photos-1440.jpg`).
- Photos: portrait photos (cake 3:4, people 2:3) are cropped into the same landscape window as the landscape ones in the make step; the cake's top and the people photo's ceiling are cut. (Check what the recipient sees below.)
- Photos at 4 of 4: the button still reads "Add more", dimmed; it should say the box is full (or disappear) rather than look like a faded call to action.
- Photos: the four caption fields all have the same accessible name ("Write a line on it", from the placeholder), so a screen reader cannot tell which photo each belongs to. (Earlier / Later / Remove are labelled per photo: good.)
- Fine: 4 real photos uploaded at once (one 10.7 MB, 6240×4160); resized to 1600 px long edge (portrait 1200×1600, 1024×1536 kept); "Making it smaller" placeholders while working; reorder keeps focus on the moved photo's button; remove announces "Photo removed." and moves focus to the next photo's Remove; re-add works (its caption starts empty, as expected); privacy wording under the photos is present and plain.

- Testing note: from 15:40 the app window's display scale became 1.5 and the browser tool's screenshots captured only the top-left 960×600 of a 1440×900 viewport. From then on desktop screenshots were taken with a temporary visual-only `transform: scale(0.6667)` on `<html>` (layout still 1440 wide, media queries unchanged). In those, anything `position: fixed` drawn after scrolling (the bottom bar) appears in the wrong place: that is my artifact, not the app's.
- Refresh on step 3 and browser Back/Forward between steps 2 and 3: step, letter, underline, 4 photos and captions all kept. Fine.
- Voice, no microphone: "Start recording" gives "The microphone is blocked for this page. Allow it in your browser's site settings, then try again." as an alert, and focus moves to it. Privacy wording present. Fine.
- Promises: "Add a promise" focuses the new line; removing the 4th moves focus to the line above; the add button disappears at 4. Fine.
- Promises, should fix: the heading field shows "A few promises" as a placeholder, which reads as a filled-in default, but Next refuses to move on with "Give the promises a heading" in small pale pink on the red band (low contrast). Either use the placeholder as the default heading or make it visibly empty (`19-make5-promises-heading-required-1440.jpg`).
- Promises, small: the "37 / 60" count sits on top of the focused line's orange outline, bottom right.
- Steps 4 (voice) and 6 (tickets) are centred at x≈400 like step 1, while 2, 3, 5 and 7 start at x≈220: the column jumps sideways step to step at 1440.
- Tickets: adding a ticket focuses its first field; "Add another ticket" focuses ticket 2's first field. Question lock reveals question and answer fields. Fine.
- Wrapping: until the sender picks a ribbon, changing the paper silently switches the ribbon (Confetti→Candy stripes turned Cranberry into Navy; Night stars turned it Marigold). Once a ribbon is picked by hand it is kept. Reasonable, but nothing says it happened (no visible or announced note).
- Wrapping, 1440, should fix: the live 3D parcel is a ~250 px square in the left column and its canvas has its own lighter rectangle with bokeh, so on Midnight it reads as a box pasted on the page rather than the parcel sitting on the table; the right ~40% of the screen is empty (`23-make7-wrap-midnight-1440.jpg`).
- Wrapping, small: on the Midnight table the Navy ribbon swatch nearly disappears (navy on navy).

- Look-over, 1440, should fix: everything in the box is stacked in one ~380 px column on the left, the wrapped-parcel picture and "What happens to it" sit far right, and the middle third of the screen is empty for the whole scroll (`25-make8-lookover-1440.jpg`, `26-make8-lookover-scrolled-1440.jpg`).
- Look-over, small: the letter preview stops after the first paragraph with no fade or "…", so it looks clipped rather than excerpted.
- Look-over copy is right: "a letter, four photos, three promises and two tickets", "Nothing you wrote was sent to an AI" (no draft used), 60-day deletion, who can see replies.
- "Wrap and get the link": gift `6nveep9nbd` saved and the page moved to `/w/6nveep9nbd` within ~3.5 s. **The packing animation could not be judged**: the browser pane was hidden (the session was not open in any window), so frames did not paint; I only saw the look-over, then the sender's page.
- Sender's page, **should fix**: "Copy gift link" gives no feedback when the clipboard refuses (blocked here; also happens in some in-app browsers): `SharePanel.tsx` catches the error and does nothing, and the link itself is never printed as text on the page. A sender in that position has no way to get the link except the QR code or "Open it here". Show the URL as selectable text, and say "Couldn't copy: press and hold the link" on failure. (`src/ui/SharePanel.tsx:30-38`)
- Sender's page, 1440: one ~500 px column in the middle, no picture of the wrapped parcel, the rest of the screen empty; the heading breaks as "Amira hasn't opened it / yet" (`27-sender-before-1440.jpg`). The page is on Evergreen though the gift's table is Midnight.
- Sender's page: focus is on `<body>` on arrival (not the heading), unlike the make steps.

- Recipient `/g/6nveep9nbd`, 1440, opened in a second tab with the sender's page open in the first: the wrapped parcel has the right paper (Night stars), ribbon (Marigold), table (Midnight, with meteors) and tag ("for Amira / from Sam"). Ribbon pulled by dragging the bow; "Now tear the paper"; tearing by drag works, strips curl and the paper comes away after ~7 strokes; the box opens; the sender's page changed to "Amira opened it / Opened the box" live, without reload. Fine.
- Opening, should fix: at the moment the paper comes away, a black rectangle appears in the middle of the torn top (`33-open-tear-threshold-black-hole-1440.jpg`), and after the box is open a small dark lump stays in the bottom of the otherwise empty, glowing box for good (`35-open-dark-lump-in-box.png`). It reads as a rendering glitch.
- Opening: the end state has the open box at the top and the objects starting at y≈600 of 900, so at 1440×900 only the letter and the top half of the photos are in view; the rest needs a scroll the page does not hint at (only "Pick anything up to use it, or push things about the table.").
- Letter in hand: unfolds, the hand-drawn underline draws across both lines of the phrase, ends correctly; sign-off is just "Sam" (no repeated name, the 7d81817 fix holds); focus goes into the dialog and back to the letter's button on "Put it back". Fine.
- Photos in hand, **should fix**: every photo is cropped to a square (`object-fit: cover`), so landscape shots lose a third of their width and the 2:3 portrait of the kids loses a third of its height; there is no way to see the whole photo. The print in hand is only ~360–400 px wide on a 1440×900 screen (`40-open-photos-3-portrait-cropped-1440.jpg`).
- Photos in hand: Previous/Next flip with "n of 4" announced, captions correct and in order (the reorder held). At 4 of 4 the Next arrow is dimmed but not disabled (`aria-disabled` absent) — small.

- Coupons: Redeem stamps "Redeemed" and the sender's page showed "Redeemed a promise / One beach day…" live. **Focus falls to `<body>` after Redeem** (the button it was on is removed). The stamp is drawn over the coupon's words ("pick the"), and the header says "Tear one off when you want it" while the control says "Redeem" (`43-open-coupon-redeemed-stamp-over-text-1440.jpg`).
- Sender's page while the recipient acts: once showed "Reconnecting to check for news." (the sender tab was in the background), and recovered by itself within ~6 s without losing anything. Fine.
- Scratch ticket: scratching by drag reveals the code, Copy and "Open link" (example.com); sender sees "Revealed the ticket / A weekend at the coast cottage" live. Fine.
- Question ticket: "towel" → "That's not it. 4 tries left.", field keeps focus with the wrong answer selected; "sandal " (lower case, trailing space) opens it; focus moves to Copy. Copy with the clipboard blocked selects the code and says so. Sender sees it live. Fine.
- Tickets in hand at 1440: the held ticket is only ~470 px wide, barely bigger than on the table.
- Reactions: each sends; the sender's page lists Confetti, Love, Bravo, Wow live, and plays the bursts (all queued ones at once when the tab comes to the front). On the recipient's side there is no text that says it was sent and nothing is announced to a screen reader; only Confetti showed a visible burst in the screenshots. Small.
- Note: sends, shows as a sent bubble above the field, arrives live on the sender's page as "Sent you a note". **Focus falls to `<body>` after "Send note"**. Small–should fix (keyboard users lose their place at the end of the page).
- Sender's activity list has no times on any entry ("Opened the box", "Redeemed a promise"…). Small.

- Reload of both pages: the recipient's page comes back open (no unwrapping again), coupon still stamped, both codes still shown; the sender's page shows the full history after reload. Fine. Small: after reload the recipient's own sent note is gone from their page (they cannot see what they sent).
- After a reload the open box has no dark lump; it only appears after a live opening.
- "Wrap a gift back" (from `/g/6nveep9nbd`): `/make` starts at step 1 with For = Sam, From = Amira, focus on the heading. Fine (the known problem is fixed).
- Draft, "Replace it": with a line already in the letter, "Draft it for me" first asks "A draft will replace the letter you've written. You can put yours back afterwards. Replace it / Keep mine". Good.
- Draft press 1 (15:50) failed at once with "The connection dropped before the draft was finished. Try again." The cause was the dev server itself: `localhost:5273` refused connections at that moment (main had just moved to `43d3b4e`). The request never reached the server, so nothing was spent. The letter I had typed was kept. Small copy point: "dropped before the draft was finished" is not true when it never started; "Couldn't reach the server" would be.

- Draft press 2 (15:52, server back, page had reloaded itself and kept every field): "Replace it" again, then the sheet sits **empty with only a pen icon for ~5 s** before text starts ("Drafting the letter" + Stop beside the note). Text then writes in with the pen following; done in ~15 s. Afterwards: "This is the draft. Put back what I wrote" and "Draft it again" (not pressed: two-press limit). `56-draft-done-1440.jpg`.
  - What I typed about Sam: "My brother Sam. Lives two hours away, drives up every month anyway. Fixes my bike, burns the toast, owns a Labrador called Biscuit who steals sandals at the beach."
  - Letter: **64 words, 329 characters, ends on a full sentence, not cut off.** Sign-off "With love," (name not repeated).
  - Details not in the description: "and got me through plenty of things I never say out loud" (an emotional claim the sender did not make); "Biscuit **still** steals sandals" (mild). Nothing else invented; no brands.
  - The draft also filled promises: heading **"Sam's Toast-Saving Promises"** — reads as promises Sam makes, when they are Amira's to Sam, and the title case is odd; the three promises themselves are fine ("A long phone call, whenever you need one", "I'll make the toast and watch it closely", "Sandals kept out of Biscuit's reach at the beach"). Wrapping suggestion: Spots, Navy, Ribbon Skip.

- Packing animation (gift `ec84e3rquu`, foreground tab this time, screenshots every ~0.5 s): "Wrapping it for Sam" over the open box on the felt, the letter and the coupons drop into the box, then — within ~1.5 s, between two screenshots — the page is already the sender's page. **I never saw the lid go on, the paper wrap or the ribbon tie**; either they run in under ~1.5 s or the hand-over cuts to the page before them. Worth a look by the owner of `src/make/**` packing: as seen, it ends on an open box. A "Skip" link is offered under it. (`58-packing-*.jpg`)
  - Why, most likely: `PackingTable.tsx` says the packing (tissue, lid, paper, ribbon, tag) takes ~3.5 s at `PACK_SPEED = 1.45`, but `StepsFinish.tsx` moves to the sender's page at `PACK_LIMIT_MS = 4200` regardless. In my run the items were still dropping in ~3.5 s after the press, so the cap cut the animation before the lid. If the animation is frame-driven, any slower device (or a throttled tab) will see the same: the sender's last sight of the box is open and unwrapped. Caveat: the browser pane may have been rendering below 60 fps. Suggest: let the page wait for `onDone` (with a longer safety cap), or make the animation time-based.
- Sender's page for a time-locked gift: "It stays wrapped until Thursday, December 3 at 3:56 PM. You can send the link now." Good.
- Time lock, recipient (`/g/ec84e3rquu` before 15:56): wrapped parcel with the drafted wrapping (Spots, Navy, tag "for Sam / from Amira"), "This opens on Thursday, December 3 at 3:56 PM", "Amira chose when you can open it. Keep this link and come back then; it can't be opened before." No way in; `GET /api/gifts/ec84e3rquu` returns only `{locked, openAt, to, from, wrapping}`. Fine. Small: on the day itself it could say "today at 3:56 PM".
- Missing gifts: `/g/zzzzzzzzzz`, `/g/`, `/g/%3Cscript%3E..%2F` → "There's no gift at this address … Ask whoever sent it to share the link again. / Go to the start". `/w/zzzzzzzzzz` → "The address may be mistyped. Gifts are also cleared away after 60 days, along with anything that came back. / Make a gift" (the sender-side wording is now right). Small: any unknown path, e.g. `/something-else`, also says "no gift at this address … ask whoever sent it".

- The dev server on 5273 went down a second time at ~15:56 (another session restarting it). The recipient page showed "Reconnecting. Keep going, nothing is lost." at the bottom — right behaviour.
- Phone 375, sender's page after opening: no sideways scroll, activity list readable, tap areas extended to ≥44 px by `::after` (logo 122×48, Sound 91×44, link 213×46). Small: the reaction names are gold pills that look like buttons but do nothing.
- Phone 375, recipient's page after opening (seen from a tab that had not opened it): box at the top, "Tap anything to pick it up." (right verb for touch), objects full width. The photo print shows a grey blank for a moment before the photo fades in. Photos served at 196–321 KB each (limit 400 KB). Fine.
- Tickets on another tab/device: "You've opened this before. Scratch it again to see it." / "Answer again to see it." So on a second device the recipient must answer the question again (a fresh try against the limit). Honest and acceptable; worth knowing.

- 360×740, opened gift: no sideways scroll (the 3D canvas is 600 px wide but clipped, not scrollable). Small: the "Sound on" pill's text is 4 px wider than its box (`scrollWidth 87 > clientWidth 83`), so the "n" sits on the pill's edge (`76-sound-pill-tight-360.png`).
- 768×1024, opened gift: box, hint and objects centred and sized well. Fine (`77-open-after-768.jpg`).
- Keyboard, opened gift at 1440: Tab goes logo → Sound → each object, with a clear gold 2.7 px outline every time; Enter picks an object up; focus is trapped inside the held object (Put it back → Previous → Next → Put it back); Escape puts it back and focus returns to the object. Fine. Small: Left/Right arrow keys do not flip photos.

- **Blank page when a page's code cannot load.** With the server down, pressing "Wrap a gift back" on an already-open gift changed the address to `/make` and left a completely empty page: `Uncaught TypeError: Failed to fetch dynamically imported module …/src/make/index.ts`, no message, no retry. The four pages are `lazy()` imports in `src/App.tsx:7-10` with no error boundary. On the real site the same happens to anyone holding a page open across a deploy (old chunk names gone) or on a flaky phone connection: they press "Make a gift" / "Wrap a gift back" / "Open it here" and get a blank screen. Should fix: an error boundary around the `Suspense` that says "Couldn't load this page" with a reload button.

- **Server restart (lead confirmed, ≈15:56–16:01; main now `823227e`).** Pages open across it: the recipient page (`/g/6nveep9nbd`) showed "Reconnecting. Keep going, nothing is lost."; the time-locked page that tried to open at 15:56 showed "The gift didn't load / Check your connection, then try again / Try again"; both came back by themselves when the server returned (Vite reloaded them). The blank `/make` page (finding 3) also came back after the reload. The blank screen is still worth fixing: the cause here was the restart, but on the real site the same unhandled chunk-load error follows a deploy.
- Draft notes above are from the prompt before `823227e` (which changes how drafts are written); the quality findings may already be out of date.
- **Time lock, repeated after the restart** with gift `jtbkb2fx67` (made by `POST /api/gifts`, opens 16:04:00): the locked page loaded at 16:02:13, stayed locked, and at 16:04:05 turned into the wrapped parcel ("A gift for Noor, from Flow check / Pull the ribbon") **by itself, in the same page, without a reload**. Boughs paper, Cranberry ribbon, Oak table all right (`62-timelock-opened-by-itself-1440.jpg`). Fine.
- Keyboard, wrapped parcel (`ec84e3rquu`): Tab goes logo → Sound → "Pull the ribbon" (now a visible pill with the gold outline, not hidden under the canvas: the known problem is fixed) → "Open it for me". Enter on "Open it for me" opens the box, and focus lands on the first object ("Letter from Amira. Pick it up"). Fine.
- Phone 375, make: step 1 (with the "Your gift for Amira is wrapped. See if it's been opened" banner from an earlier gift), letter, photos (3 uploaded), promises: no sideways scroll, nothing clipped. Small: the photo print buttons Earlier / Later / Remove are 38–55 × 41 px with no extended hit area (under 44 px).

- Phone 375, make (cont.): tickets (the "Admit one" stub takes ~55 px but fields stay usable), wrapping (live parcel shown large and centred — better than at 1440, though its canvas still has a visible lighter square), look-over. No sideways scroll anywhere. Sent as `4gb82kapcs`.
- Look-over and recipient: with the sign-off left empty, the letter ends with just "Sam", but on the letter step the empty sign-off shows a grey script "Love," placeholder that reads like part of the letter. The sender sees "Love, Sam" while writing and the recipient gets "Sam". Small.
- **Packing at 375 (foreground tab, ~0.3 s between frames):** things drop in, the tissue folds over, the tag appears beside the box — and then the sender's page. Again no lid, no paper, no ribbon (`87-packing-375-b-last-frame.jpg`). Confirms finding 1.
- Sender's page at 375 before opening: QR, Copy, "Open it here", "Make another gift" all fit; fine (`88-sender-before-375.jpg`).
- Recipient at 375 (`/g/4gb82kapcs`): wrapped parcel right (Confetti, Cranberry, tag). Pulling the ribbon by drag works. **After the ribbon comes off, the tag slides to the right edge and is cut off by the screen ("for Ami…/from Sa…") through tearing and opening** (`91-open-ribbon-off-tag-clipped-375.jpg`). Should fix (small screen only).
- **Tearing at 375 is slow:** each finger-length drag (≈380 px) tears only a short strip; after 11 strokes about a third of the top was torn and it had not come away (`92-open-tearing-11-strokes-375.jpg`). At 1440 it took ~7. On a real phone this may feel like work rather than play. Should fix (tune the threshold or strip length for small screens), or at least the hint could say "keep tearing".
- "Open it for me" at 375: finishes the tear, sides fall, box opens, objects appear; no dark lump this time. Fine (`94-open-done-375.jpg`).
- Photos in hand at 375: same square crop (`95-open-photo-portrait-cropped-375.jpg`); a photo with no caption leaves a blank white band; the print in hand is barely larger than on the table.

- **Keyboard only, make flow at 1440** (fresh gift in a second tab): each step puts focus on its heading; Tab then goes through the fields in visual order (For → From → Next; letter → sign-off → "few words" → Draft it for me → Back → Next; photos: Choose photos → Back → Skip this; wrapping: Paper, Ribbon, Table and Tune as radio groups that move with the arrow keys and update the live parcel, then Play the tune, then the open-when radios). Every stop had a visible gold ring, nothing was hidden under the bottom bar or off-screen, and Back/Forward and pressing the logo mid-flow lost nothing. "Underline this" is skipped while nothing is selected (right). Earlier in the run: Add a promise / remove a promise / add a ticket / the refused recording all put focus somewhere sensible.

## Checked and fine

(Details for each are in the notes above.)

- Names, letter typing, hand underline (draws correctly for the recipient across two lines), sign-off without a repeated name.
- Four real photos at once, including 10.7 MB / 6240×4160: resized in the browser to 1600 px long edge, served at 196–321 KB each; captions; reorder (focus follows); remove (announced) and re-add.
- Refresh and Back/Forward mid-flow, a reload after the server restart, and pressing the logo mid-flow: nothing lost.
- Voice step with no microphone: clear refusal, focus to the message, privacy wording.
- Promises add/remove with focus kept; tickets (scratch and question); the answer is not stored in the gift.
- Wrapping pickers (all papers, ribbons, tables) update the live parcel; arrow keys work.
- Look-over copy and privacy wording; "Nothing you wrote was sent to an AI" only when true.
- Save, sender's page, QR, "Open it here".
- Recipient: right paper, ribbon, table and tag; ribbon pull and tear by drag; "Open it for me" by mouse and by keyboard; letter, photos, scratch ticket, question ticket (wrong then right, case-insensitive), coupon redeem, four reactions, a note — each reached the sender's page live without a reload.
- Reload of both pages: state kept; the gift does not unwrap again.
- "Wrap a gift back" carries the names swapped.
- Time lock: the locked page and the API hide everything; it opens by itself at the time, without a reload.
- Missing and malformed addresses on `/g/` and `/w/`.
- Keyboard: visible focus everywhere checked; dialog focus trap, Escape, focus return; "Pull the ribbon" focusable and visible.
- No sideways scrolling at 375, 360, 768 or 1440 on any screen checked.
- Pages open across the server restart showed "Reconnecting…" and recovered by themselves.

## Could not check, and why

- **Recording a voice note**: the browser pane blocks the microphone. Only the refused state was seen; playback was not tested this run.
- **Sound**: no audio reaches me; the tune, rip and music box were not heard.
- **The packing animation's later stages**: never visible, because the page moves on first (finding 1), so I cannot say whether the lid, paper and ribbon look right.
- **Smoothness of motion**: the app window was not in front for most of the run, so the pane may have been throttled. I judged end states and sampled frames, not frame rate. The first frame after every navigation was empty felt (entrance fade or dev-mode module loading; first contentful paint measured at 84 ms) — not judged.
- **"Draft it again"**: not pressed (two-press limit; press 1 hit the server while it was down and never reached the model). Draft quality was judged on the prompt *before* `823227e`, which changed drafting after my draft.
- **Real phone and touch**: phone sizes were emulated in a desktop browser with mouse drags, not a touchscreen.
- **The landing page**: quick look only, as asked (another session owns it). At 1440 and 375 it renders, the parcel and story sections are in place, no sideways scroll. On the phone, part-way through the scroll, the sample letter dissolves into a blank white strip under the pinned box (by design, but it reads as empty) (`06-landing-375-letter-dissolve.jpg`).
- **Some 1440 screenshots after 15:40**: the tool cropped background-tab screenshots at display scale 1.5; I worked round it (see the testing note), so a few desktop shots draw the bottom bar in the wrong place — my artifact, not the app's.

## Test gifts created

All left in place on the local server. Rechecked at 16:09, after the restart: all four load from `GET /api/gifts/:id`, and `6nveep9nbd` still has its redeemed coupon and both revealed tickets in its stored state.

- `6nveep9nbd` — Sam → Amira: letter with underline, 4 photos, 3 promises (1 redeemed), 2 tickets (scratch; question "What did the dog steal at the beach?", answer "sandal"), all four reactions and a note. Night stars / Marigold / Midnight.
- `ec84e3rquu` — Amira → Sam (wrap back), drafted letter and promises, time-locked to 15:56, then opened with "Open it for me" by keyboard.
- `jtbkb2fx67` — Flow check → Noor, made by `POST /api/gifts`, time-locked to 16:04, opened by itself; still wrapped.
- `4gb82kapcs` — Sam → Amira, made at 375: short letter, 3 photos; opened at 375 (tear by hand, then "Open it for me").

## Screenshots

83 files, saved outside the repo (not committed) in:
`C:\Users\abid1\AppData\Local\Temp\claude\s\658082440358\scratchpad\shots\`

Names are numbered in run order: `0x` landing; `1x`–`2x` make at 1440; `3x`–`5x` recipient and sender at 1440; `5x`–`6x` draft, packing and time lock; `7x` after opening at 375, 360 and 768; `8x` make at 375; `9x` recipient at 375. Each problem in the table names its screenshot.
