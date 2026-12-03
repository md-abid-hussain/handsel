/**
 * The giver's side: describe someone, watch their box being made, change
 * anything, then wrap it and get the link. One page, four stages; the
 * draft lives in sessionStorage and each stage has its own history entry,
 * so neither a reload nor the back button loses work.
 */
import "./make.css";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { MotionConfig } from "motion/react";
import { GIFT_API, type Gift, type RerollTarget } from "../../shared/gift";
import { navigate, paths } from "../lib/router";
import { useBackdrop, useFinePointer, useLamplight } from "../ui/effects";
import { Shell } from "../ui/Shell";
import { streamEvents } from "./api";
import { Describe } from "./Describe";
import { Edit } from "./Edit";
import { Making } from "./Making";
import { Send } from "./Send";
import { STAGES, canReroll, emptyDraft, reducer, type Draft, type Inputs, type Stage } from "./draft";
import { loadDraft, saveDraft, sessionStore } from "./storage";
import { cleanGift } from "./validate";

interface Boot {
  draft: Draft;
  lastSent: { id: string; to: string } | null;
}

function boot(): Boot {
  const stored = loadDraft(sessionStore());
  if (!stored) return { draft: emptyDraft(), lastSent: null };
  // A box that was already wrapped is done with; start a new one, keeping the giver's name.
  if (stored.sentId) {
    return { draft: emptyDraft(stored.inputs.from), lastSent: { id: stored.sentId, to: stored.gift?.to ?? stored.inputs.to } };
  }
  return { draft: stored, lastSent: null };
}

interface MakeHistory {
  make?: unknown;
  makeDepth?: unknown;
}

function readHistory(): MakeHistory & Record<string, unknown> {
  const state: unknown = window.history.state;
  return state && typeof state === "object" ? (state as MakeHistory & Record<string, unknown>) : {};
}

function depthOf(state: MakeHistory): number {
  return typeof state.makeDepth === "number" ? state.makeDepth : 0;
}

/** Records the stage in the browser history, as a new entry or in place. */
function recordStage(stage: Stage, how: "push" | "replace") {
  const state = readHistory();
  if (how === "push") window.history.pushState({ make: stage, makeDepth: depthOf(state) + 1 }, "");
  else window.history.replaceState({ ...state, make: stage, makeDepth: depthOf(state) }, "");
}

/**
 * The box to send with a re-roll request. The part being remade may be
 * half-edited (an emptied letter, say); the server replaces it anyway, so
 * blanks there are filled in rather than blocking the request.
 */
function giftForReroll(gift: Gift, target: RerollTarget): Gift | null {
  const objects = gift.objects.map((o) => {
    if (target === "letter" && o.type === "letter") return { ...o, body: o.body.trim() || "…" };
    if (target === "coupons" && o.type === "coupons") {
      return { ...o, title: o.title.trim() || "Promises", promises: o.promises.map((p) => p.trim() || "…") };
    }
    return o;
  });
  return cleanGift({ ...gift, objects });
}

export function MakeView() {
  const [{ draft: initial, lastSent }] = useState(boot);
  const [draft, dispatch] = useReducer(reducer, initial);
  const [run, setRun] = useState(0);
  const makeStream = useRef<AbortController | null>(null);
  const rerollStream = useRef<AbortController | null>(null);
  const firstStage = useRef(true);
  const root = useRef<HTMLDivElement>(null);

  // The giver sees the table they chose while they look the box over and wrap it.
  const onChosenTable = draft.stage === "edit" || draft.stage === "send";
  useBackdrop(onChosenTable ? draft.gift?.wrapping.backdrop : undefined);
  useLamplight(root, useFinePointer());

  useEffect(() => {
    saveDraft(sessionStore(), draft);
  }, [draft]);

  // Stop network work the draft no longer wants (stopped, finished, or left behind).
  const buildRunning = draft.build?.status === "running";
  useEffect(() => {
    if (buildRunning) return;
    makeStream.current?.abort();
    makeStream.current = null;
  }, [buildRunning]);

  const rerollRunning = draft.reroll?.status === "running";
  useEffect(() => {
    if (rerollRunning) return;
    rerollStream.current?.abort();
    rerollStream.current = null;
  }, [rerollRunning]);

  useEffect(
    () => () => {
      makeStream.current?.abort();
      rerollStream.current?.abort();
    },
    [],
  );

  // The browser's back and forward buttons move between stages. Runs once, on
  // arrival; later stage changes record themselves.
  useEffect(() => {
    recordStage(draft.stage, "replace");
    const onPop = (event: PopStateEvent) => {
      const stage = (event.state as MakeHistory | null)?.make;
      const known = STAGES.find((s) => s === stage);
      if (known) dispatch({ type: "go", stage: known });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // A new stage starts at the top, with focus on its heading.
  useEffect(() => {
    if (firstStage.current) {
      firstStage.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById("make-heading")?.focus({ preventScroll: true });
  }, [draft.stage]);

  const moveTo = useCallback((stage: Stage, how: "push" | "replace") => {
    dispatch({ type: "go", stage });
    recordStage(stage, how);
  }, []);

  /** Back to an earlier stage: through the browser history when this page put an entry there. */
  const moveBack = useCallback(
    (stage: Stage) => {
      if (depthOf(readHistory()) > 0) window.history.back();
      else moveTo(stage, "replace");
    },
    [moveTo],
  );

  const startMaking = useCallback((inputs: Inputs, how: "push" | "replace") => {
    makeStream.current?.abort();
    const controller = new AbortController();
    makeStream.current = controller;
    setRun((n) => n + 1);
    dispatch({ type: "start-making" });
    recordStage("making", how);
    const body = { to: inputs.to.trim(), from: inputs.from.trim(), about: inputs.about.trim() };
    void streamEvents(GIFT_API.generate, body, controller.signal, (event) => {
      if (!controller.signal.aborted) dispatch({ type: "build-event", event });
    }).then((result) => {
      if (result.kind === "failed" && !controller.signal.aborted) dispatch({ type: "build-failed", error: result.error });
    });
  }, []);

  const stopMaking = useCallback(() => {
    makeStream.current?.abort();
    dispatch({ type: "stop-making" });
  }, []);

  /** Returns false when the box has to be fixed before it can be sent for a re-roll. */
  const startReroll = (target: RerollTarget): boolean => {
    if (!draft.gift || !canReroll(draft, target)) return true;
    const gift = giftForReroll(draft.gift, target);
    if (!gift) return false;
    rerollStream.current?.abort();
    const controller = new AbortController();
    rerollStream.current = controller;
    dispatch({ type: "start-reroll", target });
    const body = { gift, about: draft.inputs.about.trim(), target };
    void streamEvents(GIFT_API.reroll, body, controller.signal, (event) => {
      if (!controller.signal.aborted) dispatch({ type: "reroll-event", event });
    }).then((result) => {
      if (result.kind === "failed" && !controller.signal.aborted) dispatch({ type: "reroll-failed", error: result.error });
    });
    return true;
  };

  const stopReroll = useCallback(() => {
    rerollStream.current?.abort();
    dispatch({ type: "stop-reroll" });
  }, []);

  function sent(id: string) {
    // Saved now: the page is about to change and this view will not render again.
    saveDraft(sessionStore(), reducer(draft, { type: "sent", id }));
    dispatch({ type: "sent", id });
    navigate(paths.watch(id));
  }

  return (
    <MotionConfig reducedMotion="user">
      <Shell>
        <div ref={root} className="mk-root flex w-full flex-1 flex-col items-center">
        {draft.stage === "describe" && (
          <Describe
            draft={draft}
            dispatch={dispatch}
            onMake={(inputs) => startMaking(inputs, "push")}
            onBackToBox={() => moveTo("edit", "push")}
            lastSent={lastSent}
            onOpenSent={(id) => navigate(paths.watch(id))}
          />
        )}
        {draft.stage === "making" && draft.build && (
          <Making
            key={run}
            draft={draft}
            onStop={stopMaking}
            onRetry={() => startMaking(draft.inputs, "replace")}
            onDescribe={() => moveBack("describe")}
            onLookItOver={() => moveTo("edit", "replace")}
            onBackToBox={() => moveTo("edit", "replace")}
          />
        )}
        {draft.stage === "edit" && draft.gift && (
          <Edit
            draft={draft}
            dispatch={dispatch}
            onReroll={startReroll}
            onStopReroll={stopReroll}
            onBack={() => moveBack("describe")}
            onNext={() => moveTo("send", "push")}
          />
        )}
        {draft.stage === "send" && draft.gift && (
          <Send gift={draft.gift} onBack={() => moveBack("edit")} onSent={sent} />
        )}
        </div>
      </Shell>
    </MotionConfig>
  );
}
