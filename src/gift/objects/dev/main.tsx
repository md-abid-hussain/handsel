/**
 * Demo page for the gift objects (dev only, not part of the app build):
 * every object in both modes, with two sample gifts.
 * Open /src/gift/objects/dev/index.html on a Vite dev server.
 */
import { StrictMode, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { motion } from "motion/react";
import "../../../styles/index.css";
import { BACKDROP_IDS, type BackdropId } from "../../../../shared/gift";
import { armAudio } from "../../../sound";
import { BACKDROP_NAME, LabelCursor, applyBackdrop, centreOf, revealBackdrop } from "../../../ui/effects";
import { type GiftObjectEvent, GiftContents, GiftObjectView } from "..";
import { LONG_GIFT, SHORT_GIFT } from "./samples";
import { SavedGiftDemo, makeTestGift } from "./saved";

armAudio();

function clearMarks() {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("tear-here:redeemed:") || key.startsWith("tear-here:revealed:") || key.startsWith("tear-here:read:")) {
      window.localStorage.removeItem(key);
    }
  }
  window.location.reload();
}

const savedId = new URLSearchParams(window.location.search).get("gift");

function Demo() {
  const [which, setWhich] = useState<"long" | "short">("long");
  const [making, setMaking] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const gift = which === "long" ? LONG_GIFT : SHORT_GIFT;
  const [backdrop, setBackdrop] = useState<BackdropId>("evergreen");
  useEffect(() => applyBackdrop(backdrop), [backdrop]);
  const onEvent = (e: GiftObjectEvent) =>
    setLog((l) => [`${e.kind} ${e.objectId}${e.index === undefined ? "" : ` #${e.index}`}`, ...l].slice(0, 6));

  return (
    <div className="scene min-h-svh px-4 pt-6 pb-16">
      <div className="mx-auto flex max-w-md flex-wrap items-center gap-2 text-sm">
        <button type="button" className="btn btn-quiet" onClick={() => setWhich(which === "long" ? "short" : "long")}>
          Show the {which === "long" ? "short" : "long"} gift
        </button>
        <button type="button" className="btn btn-quiet" onClick={clearMarks}>
          Reset redeemed, revealed and read
        </button>
        <button
          type="button"
          className="btn btn-quiet"
          disabled={making === "working"}
          onClick={() => {
            setMaking("working");
            makeTestGift()
              .then((id) => {
                window.location.search = `?gift=${id}`;
              })
              .catch((err: unknown) => setMaking(String(err)));
          }}
        >
          {making === "working" ? "Making a saved gift…" : "Make a saved gift on the server"}
        </button>
        {savedId && (
          <a className="btn btn-quiet" href={window.location.pathname}>
            Back to the samples
          </a>
        )}
        {making && making !== "working" && <p className="w-full text-cream">{making}</p>}
        {BACKDROP_IDS.map((id) => (
          <button
            key={id}
            type="button"
            className="btn btn-quiet"
            aria-pressed={backdrop === id}
            onClick={(e) => revealBackdrop(id, centreOf(e.currentTarget), () => flushSync(() => setBackdrop(id)))}
          >
            {BACKDROP_NAME[id]}
          </button>
        ))}
        <div className="relative grid h-16 w-full place-items-center rounded border border-dashed border-cream/30 text-cream/70">
          <LabelCursor label="Pull" />
          LabelCursor: move the mouse here
        </div>
        <p className="w-full text-cream/60" aria-live="polite">
          {log.join(", ") || "Events appear here."}
        </p>
      </div>

      <h1 className="mx-auto mt-6 max-w-md font-display text-2xl text-cream">Open</h1>
      {savedId ? (
        <SavedGiftDemo id={savedId} onEvent={onEvent} />
      ) : (
        <>
      <motion.div
        key={which}
        className="mx-auto mt-4 flex w-full max-w-md flex-col gap-5 pb-10"
        initial="packed"
        animate="out"
        variants={{ out: { transition: { staggerChildren: 0.16, delayChildren: 0.25 } } }}
      >
        <GiftContents gift={gift} onEvent={onEvent} />
      </motion.div>

      <h1 className="mx-auto mt-14 max-w-md font-display text-2xl text-cream">Preview</h1>
      <div className="mx-auto mt-4 grid max-w-3xl gap-6 sm:grid-cols-2">
        {gift.objects.map((o) => (
          <GiftObjectView key={o.id} object={o} gift={gift} mode="preview" />
        ))}
      </div>
        </>
      )}
    </div>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <Demo />
  </StrictMode>,
);
