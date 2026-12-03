# Credits

Handsel's own code is under the MIT licence (see `LICENSE`). This file lists what it is built on.

## Libraries

| Package | Used for | Licence |
|---|---|---|
| `react`, `react-dom` | The pages | MIT |
| `three` | The 3D parcel | MIT |
| `motion` | Animation in the pages | MIT |
| `hono` | Routing in the server process | MIT |
| `@netlify/server` | The long-lived server process, its WebSockets and shutdown | MIT |
| `@netlify/blobs` | Storage for gifts, media, room logs and sender lists | MIT |
| `zod` | Checking every request and gift against its shape | MIT |
| `qrcode` | The QR code on the sender's page | MIT |
| `@anthropic-ai/sdk` | Calling the drafting model from the server | Apache-2.0 |
| `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `typescript`, `vitest` | Building and testing (not shipped) | MIT, Apache-2.0 (TypeScript) |

## Fonts

All three are under the SIL Open Font License 1.1, served from the app through Fontsource.

- **Caprasimo**: headings.
- **Caveat**: handwriting.
- **Hanken Grotesk**: body text.

## Interface ideas

- **Magic UI** (MIT, copyright Magic UI):
  - The label cursor (`src/ui/effects/LabelCursor.tsx`) is adapted from its Pointer component.
  - The circular backdrop reveal (`src/ui/effects/backdrop.ts`) follows the approach of its Animated Theme Toggler.
  - An earlier midnight backdrop took the idea of drifting particles and meteors from its Particles and Meteors. Both were since replaced by our own snowfall.
- **Aceternity UI**: picking an object up, tilt and sheen, loose draggable objects, the sliding selection marker and the lamplight on paper are modelled on its components, and so are the tables' own touches: the dotted glow on evergreen (Dotted Glow Background), the ribbon lines on cranberry (Background Lines) and the gold swirl on charcoal (Vortex). They are written from scratch. No Aceternity source is included.

## Sounds

- The paper and foley sounds in `public/audio/` were generated with ElevenLabs Sound Effects on the project owner's paid ElevenLabs subscription, which covers their use in this project.
- The four ready-made tunes (`public/audio/tune-*.mp3`) were generated with YuE2-3B (m-a-p; weights licensed CC BY-NC 4.0, and this is the attribution), run on the owner's own computer. Handsel is free and non-commercial.
- The music box is synthesised in the browser (`src/audio/`). It plays the tune written for a recipient and stands in for a recorded tune that has not loaded; its melodies are original to this project.
- `public/audio/CREDITS.md` lists the files.

## Name and logo

The name Handsel, the tagline "a little something" and the parcel logo (`src/ui/Logo.tsx`, `public/logo.svg`, `public/favicon.svg`) were made for this project.
