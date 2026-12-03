import { useEffect, useRef, useState } from "react";
import { GiftContents, giftMelody } from "../gift/objects";
import { SAMPLE_GIFT } from "../gift/sample";
import { lookOf } from "../gift/wrapping";
import { navigate, paths } from "../lib/router";
import { Parcel3D as Parcel, type ParcelHandle, type Stage } from "../parcel3d/Parcel3D";
import { ParcelStage, Unpacked } from "../parcel/ParcelStage";
import { musicBox } from "../sound";
import { Shell } from "../ui/Shell";

const HINT: Record<Stage, string> = {
  ribbon: "Pull the ribbon",
  paper: "Now tear the paper",
  falling: "",
  lifting: "",
  contents: "",
};

const LOOK = lookOf(SAMPLE_GIFT.wrapping);
const TAG = { to: SAMPLE_GIFT.to, from: SAMPLE_GIFT.from };

/** The front door is itself a gift: the first thing a visitor does is open it. */
export function Landing() {
  const parcel = useRef<ParcelHandle>(null);
  const [stage, setStage] = useState<Stage>("ribbon");

  useEffect(() => {
    musicBox.setMelody(giftMelody(SAMPLE_GIFT));
  }, []);

  return (
    <Shell>
      <h1 className="sr-only">Tear Here: make a gift they get to tear open</h1>
      <ParcelStage
        stage={stage}
        hint={HINT[stage]}
        parcel={parcel}
        contents={
          <>
            <GiftContents gift={SAMPLE_GIFT} />
            <Unpacked tilt={0.6}>
              <article className="sheet px-6 py-7">
                <h2 className="font-display text-[1.9rem] leading-[1.05]">Make one for someone</h2>
                <p className="mt-3 max-w-[36ch] text-[1.05rem] leading-relaxed">
                  Say who it's for and a little about them. A letter and a few promises are drafted for you to
                  change, and you can add the real present. Then send the link; they tear it open themselves.
                </p>
                <button type="button" className="btn btn-primary mt-5" onClick={() => navigate(paths.make)}>
                  Make a gift
                </button>
              </article>
            </Unpacked>
          </>
        }
      >
        <Parcel ref={parcel} paper={LOOK.paper} ribbonColor={LOOK.ribbonColor} tag={TAG} interactive onStage={setStage} />
      </ParcelStage>
    </Shell>
  );
}
