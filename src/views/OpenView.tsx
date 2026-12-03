import { useEffect, useRef, useState } from "react";
import type { Reaction } from "../../shared/protocol";
import { DemoContents } from "../gift/DemoContents";
import { wrappingForRoom } from "../gift/wrapping";
import { navigate } from "../lib/router";
import { useRoom } from "../live";
import { Parcel3D as Parcel, type ParcelHandle, type Stage } from "../parcel3d/Parcel3D";
import { ParcelStage } from "../parcel/ParcelStage";
import { sfx } from "../sound";
import { Fx, type FxHandle } from "../ui/Fx";
import { ReplyPanel } from "../ui/ReplyPanel";
import { Shell } from "../ui/Shell";

const HINT: Record<Stage, string> = {
  ribbon: "Pull the ribbon",
  paper: "Now tear the paper",
  falling: "",
  lifting: "",
  contents: "",
};

/** The recipient's screen: untie, tear, open, then send something back. */
export function OpenView({ id }: { id: string }) {
  const parcel = useRef<ParcelHandle>(null);
  const fx = useRef<FxHandle>(null);
  const caughtUp = useRef(false);
  const [stage, setStage] = useState<Stage>("ribbon");

  const { room, status, error } = useRoom({ roomId: id, role: "opener", name: "Recipient" });
  const { paper, ribbonColor } = wrappingForRoom(id);
  const elsewhere = error === "opener_taken" || error === "replaced";

  useEffect(() => {
    if (!room) return;
    return room.listen({
      onSync(events, phase) {
        // Only on first load (a refresh mid-opening). After that this device
        // is the source of truth and must not be rewound by a reconnect.
        if (caughtUp.current) return;
        caughtUp.current = true;
        parcel.current?.sync(events, phase);
      },
    });
  }, [room]);

  function react(kind: Reaction) {
    room?.sendReact(kind);
    fx.current?.burst(kind);
    sfx.pop();
  }

  if (elsewhere) {
    return (
      <Shell>
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          <h1 className="font-display text-3xl leading-tight">This gift is open on another screen</h1>
          <p className="mt-3 max-w-[34ch] text-cream/80">
            It can only be unwrapped in one place at a time. Close the other tab or device, then reload this page.
          </p>
          <button type="button" className="btn btn-primary mt-6" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <Fx ref={fx} />
      <ParcelStage
        stage={stage}
        hint={HINT[stage]}
        parcel={parcel}
        contents={
          <>
            <DemoContents />
            <ReplyPanel
              to="them"
              onReact={react}
              onNote={(text) => room?.sendNote(text)}
              onGiftBack={() => navigate("/")}
            />
          </>
        }
      >
        <Parcel
          ref={parcel}
          paper={paper}
          ribbonColor={ribbonColor}
          tag={{ to: "you", from: "someone who knows you" }}
          interactive
          onStage={setStage}
          onUntie={() => room?.sendPhase("tearing")}
          onTear={(strokeId, pts) => room?.sendTear(strokeId, pts)}
          onOpen={() => room?.sendPhase("open")}
        />
      </ParcelStage>

      {status === "reconnecting" && (
        <p role="status" className="mb-3 rounded-full bg-black/30 px-4 py-1.5 text-sm">
          Reconnecting. Keep going, nothing is lost.
        </p>
      )}
    </Shell>
  );
}
