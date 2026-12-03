# Handsel demo video: script and shot list

Final cut: 70 s, 1920×1080 at 60 fps, about 165 spoken words. The times below are the plan; `timeline.mjs` and `captions.json` hold the final ones (hook 0–4, title 4–5.9, make flow 5.9–28.2, unwrapping 28.2–40.2, letter, promise and ticket 40.2–46.8, two windows 46.8–64, end card 64–70).
Tone: warm, plain, a little playful. No exclamation marks, no company or model names other than Netlify.
Every frame is the real app on `http://localhost:5273`, driven by `demo/record.mjs`.

Made-up people on screen: **Maya** (recipient) and **Sam** (sender). Photos are made for this video (`demo/photos/`), not of anyone real.

| # | Time | Shot (what is on screen) | Narration (line id) |
|---|---|---|---|
| 1 | 0:00–0:05 | **Hook.** Full frame: the wrapped 3D parcel on the felt table, tag "for Maya, from Sam". The pointer grabs the ribbon and drags; the bow slides off. No logo. | **L1** Some things are better unwrapped. |
| 2 | 0:05–0:10 | The make flow, the tag step: "Maya" and "Sam" typed on the tag. | **L2** Handsel lets you pack a little box for someone, and send it as one link. |
| 3 | 0:10–0:20 | The letter step. A few words about Maya are typed, "Draft it for me" is pressed, and the letter writes itself line by line (gentle zoom on the letter). | **L3** Write their name on the tag. Say a few words about them, and a first draft of the letter writes itself as you watch. |
| 4 | 0:20–0:27 | Quick cuts: two photos dropped in with captions; a promise ("Breakfast in bed, any Sunday"); the present step, a ticket with a code (zoom on the code field). | **L4** Add a photo or two, a promise, and the real present: a code on a ticket. |
| 5 | 0:27–0:34 | Wrapping step: paper, ribbon and table picked (the preview changes each time); "Wrap and get the link"; the packing animation; the sender's page with the link. | **L5** Pick the paper, the ribbon and the table. Wrap it, and you get one link. |
| 6 | 0:34–0:42 | **Centrepiece**, full frame, recipient's page: the ribbon pulled, the paper torn in three or four strokes. | **L6** On the other end, they pull the ribbon and tear the paper. |
| 7 | 0:42–0:47 | The lid lifts, confetti, the things inside rise and come forward. App sounds (tear, lid tune) very quietly underneath. | **L7** The lid lifts, and everything comes out to be picked up. |
| 8 | 0:47–0:54 | The letter unfolds; a promise is torn off; the ticket's foil is scratched and the code appears (zoom on the code). | **L8** The letter unfolds. A promise tears off. And the ticket gives up its code. |
| 9 | 0:54–1:02 | **Two windows, recorded at the same moment.** Left: the recipient (opens a second copy of the gift, tears off a promise, picks a reaction, writes a note). Right: the sender's page changing as each happens: "opened it", the promise redeemed, the reaction, the note. Gentle zoom on the right side as each lands. | **L9** And on your page, what they do arrives as they do it: opened, a promise redeemed, a reaction and a note. |
| 10 | 1:02–1:11 | Same two windows held, a small label in the corner: "one Netlify Server process". | **L10** One always-on Netlify Server holds a live room for every gift, writes the draft as you watch, and keeps the present's code until it's earned. |
| 11 | 1:11–1:16 | **End card** in the app's look (felt green, Caprasimo, `public/logo.svg`): "Handsel. A little something." and the live address as plain on-screen text (placeholder, easy to change in `demo/cards/end.html`). Music fades out. | **L11** Handsel. A little something. |

## Narration, as read

> **L1** Some things are better unwrapped.
>
> **L2** Handsel lets you pack a little box for someone, and send it as one link.
>
> **L3** Write their name on the tag. Say a few words about them, and a first draft of the letter writes itself as you watch.
>
> **L4** Add a photo or two, a promise, and the real present: a code on a ticket.
>
> **L5** Pick the paper, the ribbon and the table. Wrap it, and you get one link.
>
> **L6** On the other end, they pull the ribbon and tear the paper.
>
> **L7** The lid lifts, and everything comes out to be picked up.
>
> **L8** The letter unfolds. A promise tears off. And the ticket gives up its code.
>
> **L9** And on your page, what they do arrives as they do it: opened, a promise redeemed, a reaction and a note.
>
> **L10** One always-on Netlify Server holds a live room for every gift, writes the draft as you watch, and keeps the present's code until it's earned.
>
> **L11** Handsel. A little something.

About 165 words.

## Claims this script relies on (tracked with claimkeeper)

- `one-liner`: pack a small box, send one link, untie and tear. No live watching of the opening is promised (L9 says replies arrive as they happen, not that the sender watches the unwrapping).
- `sender-status` and `replies`: the sender's page shows "opened it" and what came back, live.
- `ticket-hidden`: the code stays on the server until the foil is scratched or the question answered (L10).
- `hosted`: Netlify Server, one long-lived process (L10).
- `tagline`: "a little something" (L11).

## Sound

- Narration: ElevenLabs, one take per line (`demo/out/audio/L*.mp3`).
- Music: one soft, slow instrumental bed made with ElevenLabs for this video, about 20 to 24 dB under the voice, a little higher in the gaps, fading in and out.
- App sounds (paper tearing, the lid) only in shots 6 and 7, quietly, if they do not fight the voice.
