// The edit: which piece of which take is on screen when, where the camera
// looks, the callouts, and where the app's own sounds fall. Times are
// seconds in the finished video; `from` is [mark, offset] in a take
// (marks are written by record.mjs). Narration times are in captions.json.

export const LENGTH = 70;

const single = (start, end, pieces, cam, fade) => ({ kind: "single", start, end, pieces, cam, fade });
const piece = (take, mark, offset, dur, speed = 1) => ({ take, from: [mark, offset], dur, speed });

// Two windows: one wall clock for both recordings, so what changes on the
// right is what the left just did. `src` is seconds after the take's start.
const LIVE = "live-left";
const dual = (start, end, src, speed = 1, extra = {}) => ({
  kind: "dual", start, end, left: LIVE, right: "live-right",
  clock: null, src, speed, ...extra,
});

export const SHOTS = [
  // 1. Hook: the parcel, full frame; the ribbon is pulled and the bow comes away.
  single(0, 4.0, [piece("open", "ribbon-press", -1.2, 4.0)],
    [{ at: 0, win: 1, z: 1.42, fx: 0.49, fy: 0.5 }, { at: 4, win: 1, z: 1.24, fx: 0.49, fy: 0.5 }], 0.01),
  // 2. Title.
  { kind: "title", start: 4.0, end: 5.9, fade: 0.3 },
  // 3. The tag: names typed.
  single(5.9, 9.9, [piece("make", "tag", -0.3, 4.0, 1.25)],
    [{ at: 0, z: 1.25, fx: 0.24, fy: 0.46 }, { at: 4, z: 1.55, fx: 0.24, fy: 0.46 }]),
  // 4. The letter: a few words, "Draft it for me", the letter writing itself (real time).
  single(9.9, 16.4, [piece("make", "letter", 0.6, 2.1, 3), piece("make", "draft-writing", 9.2, 4.4)],
    [{ at: 0, z: 1.3, fx: 0.8, fy: 0.55 }, { at: 1.9, z: 1.3, fx: 0.8, fy: 0.55 }, { at: 2.7, z: 1.5, fx: 0.4, fy: 0.42 }, { at: 6.5, z: 1.58, fx: 0.4, fy: 0.42 }]),
  // 5. Photos, a promise, the ticket's code.
  single(16.4, 18.0, [piece("make", "photos-in", -0.4, 1.6)],
    [{ at: 0, z: 1.3, fx: 0.32, fy: 0.5 }, { at: 1.6, z: 1.4, fx: 0.32, fy: 0.5 }]),
  single(18.0, 19.6, [piece("make", "promises", 0.4, 1.6, 1.4)],
    [{ at: 0, z: 1.35, fx: 0.3, fy: 0.42 }, { at: 1.6, z: 1.45, fx: 0.3, fy: 0.42 }]),
  single(19.6, 21.8, [piece("make", "code", 0.3, 2.2)],
    [{ at: 0, z: 1.4, fx: 0.33, fy: 0.6 }, { at: 2.2, z: 1.6, fx: 0.3, fy: 0.62 }]),
  // 6. Wrapping: paper, ribbon, table; wrap; the packing; the sender's page.
  single(21.8, 25.0, [piece("make", "pick-0", -0.9, 3.2, 1.6)],
    [{ at: 0, z: 1.15, fx: 0.42, fy: 0.55 }, { at: 3.2, z: 1.28, fx: 0.45, fy: 0.55 }]),
  single(25.0, 27.0, [piece("make", "wrap-press", 1.3, 2.0, 2.0)],
    [{ at: 0, win: 0.6, z: 1.1, fx: 0.5, fy: 0.4 }, { at: 2, win: 0.6, z: 1.0, fx: 0.5, fy: 0.4 }]),
  single(27.0, 28.2, [piece("make", "sender-page", 2.5, 1.2)],
    [{ at: 0, z: 1.35, fx: 0.28, fy: 0.42 }, { at: 1.2, z: 1.4, fx: 0.28, fy: 0.42 }]),
  // 7. The other end: tear, the paper comes away, the lid lifts (real time).
  single(28.2, 37.6, [piece("open", "tear-0", -1.6, 9.4)],
    [{ at: 0, win: 1, z: 1.32, fx: 0.49, fy: 0.5 }, { at: 6.5, win: 1, z: 1.22, fx: 0.49, fy: 0.5 }, { at: 9.4, win: 1, z: 1.08, fx: 0.5, fy: 0.45 }]),
  // 8. Things come out onto the table.
  single(37.6, 40.2, [piece("open", "contents", -0.4, 2.6, 1.1)],
    [{ at: 0, win: 1, z: 1.08, fx: 0.5, fy: 0.5 }, { at: 2.6, win: 0.4, z: 1.0, fx: 0.5, fy: 0.5 }]),
  // 9. The letter unfolds, a promise tears off, the ticket gives up its code.
  single(40.2, 42.2, [piece("open", "letter", 0.9, 2.0, 1.6)],
    [{ at: 0, z: 1.2, fx: 0.5, fy: 0.45 }, { at: 2, z: 1.3, fx: 0.5, fy: 0.42 }]),
  single(42.2, 44.0, [piece("open", "coupon-tear", -0.5, 1.8, 1.6)],
    [{ at: 0, z: 1.4, fx: 0.47, fy: 0.27 }, { at: 1.8, z: 1.5, fx: 0.47, fy: 0.27 }]),
  single(44.0, 46.8, [piece("open", "scratch", -0.2, 2.8, 1.65)],
    [{ at: 0, z: 1.45, fx: 0.45, fy: 0.55 }, { at: 2.8, z: 1.75, fx: 0.42, fy: 0.55 }]),
  // 10. Proof: both windows, recorded together.
  dual(46.8, 50.3, 6.2),
  dual(50.3, 51.7, 18.3),
  dual(51.7, 52.9, 22.9),
  dual(52.9, 55.2, 29.3),
  dual(55.2, 64.0, 31.5, 0.06, {
    camRight: [{ at: 0, z: 1.0, fx: 0.5, fy: 0.5 }, { at: 8.8, z: 1.32, fx: 0.36, fy: 0.62 }],
    camLeft: [{ at: 0, z: 1.0, fx: 0.5, fy: 0.5 }, { at: 8.8, z: 1.08, fx: 0.5, fy: 0.6 }],
    note: [0.9, 8.4],
  }),
  // 11. End.
  { kind: "end", start: 64.0, end: LENGTH, fade: 0.45 },
];

// The dual shots read their own clock from the live take's start.
let liveStart = null;
for (const s of SHOTS) if (s.kind === "dual") s.clock = (u) => liveStart() + s.src + u * s.speed;
export function bindLive(take) {
  liveStart = () => take("live-left").marks.start;
}

/** Short notes that point at the one thing a line is about. */
export const CALLOUTS = [
  { text: "Written as you watch, streamed from the server", at: 12.8, until: 16.1, x: 1040, y: 190 },
  { text: "The code stays on the server until it's earned", at: 20.0, until: 21.6, x: 1010, y: 160 },
  { text: "Sent by the server only now", at: 45.4, until: 46.6, x: 1180, y: 300 },
];

/** The app's own sounds, at the moments the recorded page played them (gain in dB). */
const U = (src) => 28.2 + (src - 3.0); // the unwrap shot: open take seconds → video seconds
export const SOUNDS = [
  { file: "ribbon.mp3", at: 1.55, gain: -9 },
  { file: "tear-1.mp3", at: U(4.75), gain: -12 },
  { file: "tear-2.mp3", at: U(6.35), gain: -12 },
  { file: "tear-3.mp3", at: U(7.65), gain: -12 },
  { file: "tear-4.mp3", at: U(8.95), gain: -12 },
  { file: "rip.mp3", at: U(9.4), gain: -11 },
  { file: "lid.mp3", at: U(10.2), gain: -11 },
  { file: "shimmer.mp3", at: U(10.4), gain: -14 },
  { file: "tune-lullaby.mp3", at: U(10.55), gain: -13 },
  { file: "tissue.mp3", at: 37.9, gain: -14 },
  { file: "tear-2.mp3", at: 42.65, gain: -14 },
];

/** The silent loop for the submission's picture field: the unwrapping, without captions. */
export const LOOP = [28.6, 39.6];
