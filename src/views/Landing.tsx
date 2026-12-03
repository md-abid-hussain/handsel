import { useRef, useState } from "react";
import { wrappingFor } from "../gift/wrapping";
import { navigate, paths } from "../lib/router";
import { createRoom } from "../live";
import { Parcel3D as Parcel, type ParcelHandle, type Stage } from "../parcel3d/Parcel3D";
import { ParcelStage, Unpacked } from "../parcel/ParcelStage";
import { Shell } from "../ui/Shell";

const HINT: Record<Stage, string> = {
  ribbon: "Pull the ribbon",
  paper: "Now tear the paper",
  falling: "",
  lifting: "",
  contents: "",
};

/** The front door is itself a gift: the first thing a visitor does is open it. */
export function Landing() {
  const parcel = useRef<ParcelHandle>(null);
  const [stage, setStage] = useState<Stage>("ribbon");
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { paper, ribbonColor } = wrappingFor("confetti");

  async function startLive() {
    setStarting(true);
    setProblem(null);
    try {
      navigate(paths.watch(await createRoom()));
    } catch {
      setProblem("That didn't start. Check your connection and try again.");
      setStarting(false);
    }
  }

  return (
    <Shell>
      <ParcelStage
        stage={stage}
        hint={HINT[stage]}
        parcel={parcel}
        contents={
          <>
            <Unpacked tilt={-1}>
              <article className="sheet px-6 py-7">
                <h1 className="font-display text-[2rem] leading-[1.05]">A gift they get to tear open.</h1>
                <p className="mt-3 max-w-[34ch] text-[1.05rem] leading-relaxed">
                  Make a small box of things for one person: a letter, a few promises, a tune. Send it as a
                  link. They pull the ribbon and tear the paper themselves, then send something back.
                </p>
              </article>
            </Unpacked>
            <Unpacked tilt={0.8}>
              <article className="sheet px-6 py-6">
                <h2 className="font-display text-xl">Send a sample one</h2>
                <p className="mt-1.5 max-w-[36ch] text-[0.95rem] leading-relaxed opacity-80">
                  You get a link to pass on, and a page that shows when it's opened and what they said.
                </p>
                <button type="button" className="btn btn-ink mt-4" onClick={startLive} disabled={starting}>
                  {starting ? "Wrapping" : "Send a sample gift"}
                </button>
                {problem && (
                  <p role="alert" className="mt-3 text-sm font-medium text-cranberry">
                    {problem}
                  </p>
                )}
              </article>
            </Unpacked>
          </>
        }
      >
        <Parcel
          ref={parcel}
          paper={paper}
          ribbonColor={ribbonColor}
          tag={{ to: "you", from: "Tear Here" }}
          interactive
          onStage={setStage}
        />
      </ParcelStage>
    </Shell>
  );
}
