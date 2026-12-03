/**
 * Dev only: makes a real gift on the app's dev server (through this page's
 * /api proxy) and opens it the way a recipient would, with its id and state.
 */
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { GIFT_API, type Gift, type GiftState, type LoadGiftResponse, type SaveGiftResponse } from "../../../../shared/gift";
import { type GiftObjectEvent, GiftContents, GiftObjectView } from "..";

const PHOTOS = [
  { caption: "The lake, the morning it froze", sky: "#1C2A4A", ground: "#F5EBDD", sun: "#EFA72B" },
  { caption: "", sky: "#1F5A4E", ground: "#B98B5E", sun: "#F3A9B6" },
  { caption: "Your first loaf. We ate all of it", sky: "#C5283D", ground: "#FBF7F0", sun: "#EFA72B" },
] as const;

/** A small painted picture, standing in for a real photograph. */
function paintPhoto(sky: string, ground: string, sun: string, wide: boolean): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = wide ? 800 : 600;
  canvas.height = 600;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("no canvas"));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(canvas.width * 0.7, 210, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = ground;
  ctx.beginPath();
  ctx.moveTo(0, 420);
  ctx.quadraticCurveTo(canvas.width * 0.4, 330, canvas.width, 440);
  ctx.lineTo(canvas.width, 600);
  ctx.lineTo(0, 600);
  ctx.fill();
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/jpeg", 0.82),
  );
}

/** A few seconds of a made-up tune, recorded the way a browser records a voice: webm/opus. */
async function recordVoice(): Promise<{ blob: Blob; seconds: number }> {
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const gain = ctx.createGain();
  gain.gain.value = 0.2;
  gain.connect(dest);
  const notes = [392, 440, 494, 523, 494, 440, 392, 330];
  const t0 = ctx.currentTime + 0.05;
  notes.forEach((f, i) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = f;
    osc.connect(gain);
    osc.start(t0 + i * 0.35);
    osc.stop(t0 + i * 0.35 + 0.3);
  });
  const recorder = new MediaRecorder(dest.stream, { mimeType: "audio/webm;codecs=opus" });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });
  recorder.start();
  await new Promise((r) => setTimeout(r, notes.length * 350 + 300));
  recorder.stop();
  await done;
  await ctx.close();
  return { blob: new Blob(chunks, { type: "audio/webm" }), seconds: 3 };
}

async function upload(blob: Blob, kind: "photo" | "voice"): Promise<string> {
  const res = await fetch(`${GIFT_API.uploads}?kind=${kind}`, { method: "POST", headers: { "Content-Type": blob.type }, body: blob });
  if (!res.ok) throw new Error(`upload ${kind}: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { key: string }).key;
}

/** Uploads a photo or three and a voice note, saves a gift with them, and returns its id. */
export async function makeTestGift(): Promise<string> {
  const photos = [];
  for (const [i, p] of PHOTOS.entries()) {
    photos.push({ key: await upload(await paintPhoto(p.sky, p.ground, p.sun, i === 1), "photo"), caption: p.caption });
  }
  const voice = await recordVoice();
  const voiceKey = await upload(voice.blob, "voice");
  const gift: Gift = {
    v: 1,
    to: "Priya",
    from: "Tom",
    wrapping: { paper: "stars", ribbon: "cranberry", melody: "lullaby", tune: null },
    objects: [
      { type: "letter", id: "lettr1", body: "A few things for you, from a year of good days.", signoff: "Love," },
      { type: "photos", id: "photo1", title: "This year", photos },
      { type: "voice", id: "voice1", title: "Play this first", key: voiceKey, seconds: voice.seconds },
      {
        type: "coupons",
        id: "coupn1",
        title: "Three promises",
        promises: ["One breakfast in bed", "A whole afternoon, phones away", "The last slice, no questions"],
      },
      {
        type: "ticket",
        id: "tickq1",
        title: "Two seats at the winter concert",
        detail: "Row F. I have checked: there is a bakery next door.",
        code: "WNTR-7F12-K93Q",
        url: "https://example.com/tickets/wntr",
        when: "Sat 14 Dec",
        lock: { kind: "question", question: "What was our first dog called?" },
      },
      {
        type: "ticket",
        id: "ticks1",
        title: "A year of audiobooks",
        detail: "",
        code: "BOOK-2026-XQ4",
        url: "",
        when: "",
      },
    ],
  };
  const res = await fetch(GIFT_API.gifts, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ gift, answers: { tickq1: "Biscuit" } }),
  });
  if (!res.ok) throw new Error(`save: ${res.status} ${await res.text()}`);
  return ((await res.json()) as SaveGiftResponse).id;
}

export function SavedGiftDemo({ id, onEvent }: { id: string; onEvent: (e: GiftObjectEvent) => void }) {
  const [loaded, setLoaded] = useState<LoadGiftResponse | { error: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch(GIFT_API.gift(id))
      .then(async (res) => (res.ok ? ((await res.json()) as LoadGiftResponse) : { error: `${res.status} ${await res.text()}` }))
      .catch((err: unknown) => ({ error: String(err) }))
      .then((value) => {
        if (live) setLoaded(value);
      });
    return () => {
      live = false;
    };
  }, [id]);

  if (!loaded) return <p className="mx-auto max-w-md text-cream/70">Loading gift {id}…</p>;
  if ("error" in loaded) return <p className="mx-auto max-w-md text-cream">Couldn't load gift {id}: {loaded.error}</p>;
  const state: GiftState = loaded.state ?? { redeemed: {}, unlocked: [] };

  return (
    <>
      <p className="mx-auto max-w-md text-sm text-cream/60">
        Saved gift {loaded.id}. State on load: redeemed {JSON.stringify(state.redeemed)}, unlocked{" "}
        {JSON.stringify(state.unlocked)}
      </p>
      <motion.div
        className="mx-auto mt-4 flex w-full max-w-md flex-col gap-5 pb-10"
        initial="packed"
        animate="out"
        variants={{ out: { transition: { staggerChildren: 0.16, delayChildren: 0.25 } } }}
      >
        <GiftContents gift={loaded.gift} giftId={loaded.id} state={state} onEvent={onEvent} />
      </motion.div>
      <h1 className="mx-auto mt-14 max-w-md font-display text-2xl text-cream">Preview</h1>
      <div className="mx-auto mt-4 grid max-w-3xl gap-6 sm:grid-cols-2">
        {loaded.gift.objects.map((o) => (
          <GiftObjectView key={o.id} object={o} gift={loaded.gift} mode="preview" />
        ))}
      </div>
    </>
  );
}
