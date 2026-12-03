# Sound credits

Every file in this folder was generated for Handsel (then called Tear Here) on 3 December 2026 with
**ElevenLabs Sound Effects v3** (`eleven_text_to_sound_v3`), from the project
owner's own ElevenLabs account. No third-party recordings, music or melodies
are used. The music box is not a recording: it is synthesised in the browser
(`src/audio/`), and its tunes are original to this project.

Each take was chosen by measurement (level, length, stereo phase, spectrum),
then trimmed of silence, folded to mono, high-passed, levelled and encoded as
128 kbps mono MP3 with ElevenLabs' own tools (ffmpeg in its sandbox).
Nobody has listened to them yet.

| File | Size | Length | Prompt | Settings |
|---|---|---|---|---|
| `tear-1.mp3` | 34 KB | 2.07 s | Crisp glossy gift wrapping paper being torn slowly by hand in one long continuous rip, close-mic, dry studio foley | 2.2 s, prompt influence 0.6; take 1 of 4 |
| `tear-2.mp3` | 34 KB | 2.08 s | same prompt | take 2 of 4 |
| `tear-3.mp3` | 31 KB | 1.85 s | same prompt | take 3 of 4 |
| `tear-4.mp3` | 36 KB | 2.20 s | same prompt | take 4 of 4 |
| `rip.mp3` | 13 KB | 0.71 s | One quick decisive rip of a large sheet of gift wrapping paper tearing clean off, crisp, close-mic, dry studio foley | 1.0 s, influence 0.6; take 1 of 2 |
| `ribbon.mp3` | 12 KB | 0.66 s | Satin ribbon pulled loose from a bow, smooth soft fabric sliding against fabric, quick swish, close-mic, dry studio foley | 0.8 s, influence 0.6; take 1 of 2 |
| `lid.mp3` | 8 KB | 0.45 s | Lid of a small cardboard gift box lifted off, soft cardboard friction slide then a light hollow release, close-mic, dry studio foley | 0.8 s, influence 0.6; take 2 of 2 |
| `tissue.mp3` | 17 KB | 0.98 s | Soft tissue paper gently parted by hand, delicate light crinkle and rustle, close-mic, dry studio foley | 1.0 s, influence 0.6; take 2 of 2 |
| `pop.mp3` | 3 KB | 0.08 s | Small party popper pop, sharp light crack followed by a soft flutter of paper confetti, close-mic, dry studio foley | 0.8 s, influence 0.6; take 2 of 2 |
| `shimmer.mp3` | 28 KB | 1.72 s | Gentle warm magical shimmer, soft airy sparkle that swells and fades away, subtle and delicate, close and intimate | 1.8 s, influence 0.5; take 2 of 2 |
| `room.mp3` | 105 KB | 6.50 s | Very quiet cosy living room tone with a faint gently crackling fireplace, soft steady background ambience | 10 s, influence 0.5, loop on; 2.0 to 8.5 s of the one take |

Together the files come to 321 KB. `room.mp3` is only fetched if the app
turns the room bed on (`sfx.ambience(true)`); the rest, 216 KB, load after
the first tap.

17 takes were generated in all (one prompt per row, four takes for the tear,
two for each one-shot, one for the room). The takes not used stay in the
owner's ElevenLabs flow "Tear Here - foley".
