# Handsel: sound credits

All of the project's credits are summarised in `CREDITS.md` at the root of the repository.

Every file in this folder was generated for Handsel in December 2026. No third-party recordings, music or melodies are used.

## Effects

The paper and foley sounds (`tear-1.mp3` to `tear-4.mp3`, `rip.mp3`, `ribbon.mp3`, `lid.mp3`, `tissue.mp3`, `pop.mp3`, `shimmer.mp3`) were generated with ElevenLabs Sound Effects v3 on the project owner's paid ElevenLabs subscription, which licenses them for this project. Each was trimmed, folded to mono, levelled and encoded as 128 kbps MP3.

## Tunes

The four ready-made tunes play when a gift's lid lifts. Only the tune a gift uses is downloaded.

| File | Tune |
|---|---|
| `tune-lullaby.mp3` | Tissue Paper Lullaby |
| `tune-skipping.mp3` | Ribbon Skip |
| `tune-wistful.mp3` | Old Postmark |
| `tune-bouncy.mp3` | Bubble Wrap Hop |

They were generated with YuE2-3B ([m-a-p/YuE2-3B](https://huggingface.co/m-a-p/YuE2-3B), GGUF build [audio-cpp/Yue2-3B-GGUF](https://huggingface.co/audio-cpp/Yue2-3B-GGUF)), run on the project owner's own computer. The model's weights are licensed [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/); this credit is the attribution. Handsel is free and non-commercial. Each tune is the opening of a generated instrumental, cut to about 22 seconds, folded to mono and encoded as 48 kbps MP3.

## Music box

The music box is synthesised in the browser (`src/audio/`). It plays the tune written for a recipient, and stands in for a recorded tune that has not loaded. Its melodies are original to this project.
