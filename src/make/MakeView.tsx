/**
 * The giver's side, one thing per page: names, a letter, photos, a voice
 * note, promises, the present, the wrapping, then a last look and the link.
 * The draft lives in sessionStorage and each step has its own history
 * entry, so neither a reload nor the back button loses work.
 */
import "./make.css";
import { useCallback, useEffect, useReducer, useRef, useState, type ReactNode } from "react";
import { MotionConfig } from "motion/react";
import { GIFT_API } from "../../shared/gift";
import { navigate, paths } from "../lib/router";
import { useBackdrop, useFinePointer, useLamplight } from "../ui/effects";
import { Shell } from "../ui/Shell";
import { streamEvents } from "./api";
import { StepFrame } from "./Frame";
import { PhotosStep, VoiceStep } from "./StepsMedia";
import { SendStep, WrappingStep } from "./StepsFinish";
import { LetterStep, PresentStep, PromisesStep, WhoStep } from "./StepsWriting";
import {
  STEPS,
  canDraft,
  emptyDraft,
  filledTickets,
  reducer,
  stepAfter,
  stepBefore,
  writtenPromises,
  type Draft,
  type DraftTarget,
  type Step,
} from "./draft";
import { syncAfterSave } from "./senders";
import { localStore, rememberSent } from "./sent";
import { loadDraft, saveDraft, sessionStore } from "./storage";
import { focusFirstInvalid } from "./ui";
import { usePhotoUploads } from "./uploads";
import { aboutError, stepErrors } from "./validate";

interface Boot {
  draft: Draft;
  lastSent: { id: string; to: string } | null;
}

function boot(): Boot {
  const stored = loadDraft(sessionStore());
  if (!stored) return { draft: emptyDraft(), lastSent: null };
  // A box that was already wrapped is done with; start a new one, keeping the giver's name.
  if (stored.sentId) return { draft: emptyDraft(stored.from), lastSent: { id: stored.sentId, to: stored.to } };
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

/** Records the step in the browser history, as a new entry or in place. */
function recordStep(step: Step, how: "push" | "replace") {
  const state = readHistory();
  if (how === "push") window.history.pushState({ make: step, makeDepth: depthOf(state) + 1 }, "");
  else window.history.replaceState({ ...state, make: step, makeDepth: depthOf(state) }, "");
}

const TITLE: Record<Step, (to: string) => string> = {
  who: () => "Who is it for?",
  letter: (to) => `A letter for ${to}`,
  photos: () => "Photos",
  voice: () => "A voice note",
  promises: () => "Promises",
  present: () => "The present",
  wrapping: () => "Wrap it",
  send: (to) => `${to === "them" ? "The" : `${to}'s`} box`,
};

const LEAD: Record<Step, string> = {
  who: "A box of memories and a present, wrapped for one person. Start with the tag.",
  letter: "Write it yourself, or have a first version drafted and make it yours.",
  photos: "A few moments you shared. Each one comes out of the box as a print with your line on it.",
  voice: "A short message in your own voice, for them to play when they open the box.",
  promises: "Small things you'll do for them, given as coupons to tear off.",
  present: "Something you bought elsewhere, tucked into the box.",
  wrapping: "This is the first thing they see.",
  send: "A last look before it's wrapped.",
};

const OPTIONAL: readonly Step[] = ["letter", "photos", "voice", "promises", "present"];

export function MakeView() {
  const [{ draft: initial, lastSent }] = useState(boot);
  const [draft, dispatch] = useReducer(reducer, initial);
  const [revealed, setRevealed] = useState<Step | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set());
  const stream = useRef<AbortController | null>(null);
  const firstStep = useRef(true);
  // The step shown before this one, to know which way the giver is going.
  const shownStep = useRef<Step | null>(null);
  const entering = useRef<{ step: Step | null; dir: "forward" | "back" | undefined }>({ step: null, dir: undefined });
  const root = useRef<HTMLDivElement>(null);
  const uploads = usePhotoUploads(dispatch);
  const step = draft.step;

  // The giver sees the table they chose while they wrap the box and look it over.
  useBackdrop(step === "wrapping" || step === "send" ? draft.wrapping.backdrop : undefined);
  useLamplight(root, useFinePointer());

  useEffect(() => {
    saveDraft(sessionStore(), draft);
  }, [draft]);

  // Stop network work the draft no longer wants (stopped, finished, or failed).
  const drafting = draft.drafting?.status === "running";
  useEffect(() => {
    if (drafting) return;
    stream.current?.abort();
    stream.current = null;
  }, [drafting]);
  useEffect(() => () => stream.current?.abort(), []);

  // The browser's back and forward buttons move between steps. Runs once, on
  // arrival; later step changes record themselves.
  useEffect(() => {
    recordStep(draft.step, "replace");
    const onPop = (event: PopStateEvent) => {
      const wanted = (event.state as MakeHistory | null)?.make;
      const known = STEPS.find((s) => s === wanted);
      if (known) dispatch({ type: "go", step: known });
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // A new step starts at the top, with focus on its heading.
  useEffect(() => {
    shownStep.current = step;
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    window.scrollTo({ top: 0 });
    document.getElementById("make-heading")?.focus({ preventScroll: true });
  }, [step]);

  const moveTo = useCallback((to: Step, how: "push" | "replace" = "push") => {
    dispatch({ type: "go", step: to });
    recordStep(to, how);
  }, []);

  const errors = stepErrors(draft, step);
  const errorFor = (key: string) => (revealed === step || touched.has(key) ? errors[key] : undefined);
  const touch = (key: string) => setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));

  function next() {
    const after = stepAfter(step);
    if (!after) return;
    if (Object.keys(errors).length > 0) {
      setRevealed(step);
      requestAnimationFrame(() => {
        if (!focusFirstInvalid()) document.querySelector<HTMLElement>(".mk-felt-error")?.scrollIntoView({ block: "center" });
      });
      return;
    }
    moveTo(after);
  }

  function back() {
    const before = stepBefore(step);
    if (!before) return;
    // Through the browser history when this page put an entry there, so Back and the back button agree.
    if (depthOf(readHistory()) > 0) window.history.back();
    else moveTo(before, "replace");
  }

  function startDraft(target: DraftTarget) {
    if (!canDraft(draft) || aboutError(draft.about)) return;
    if (Object.keys(stepErrors(draft, "who")).length > 0) {
      setRevealed("who");
      moveTo("who");
      return;
    }
    stream.current?.abort();
    const controller = new AbortController();
    stream.current = controller;
    dispatch({ type: "start-draft", target });
    const body = { to: draft.to.trim(), from: draft.from.trim(), about: draft.about.trim() };
    void streamEvents(GIFT_API.generate, body, controller.signal, (event) => {
      if (!controller.signal.aborted) dispatch({ type: "draft-event", event });
    }).then((result) => {
      if (result.kind === "failed" && !controller.signal.aborted) dispatch({ type: "draft-failed", error: result.error });
    });
  }

  function stopDraft() {
    stream.current?.abort();
    dispatch({ type: "stop-draft" });
  }

  function sent(id: string, ownerKey: string | null) {
    // Saved now: the page is about to change and this view will not render again.
    saveDraft(sessionStore(), reducer(draft, { type: "sent", id }));
    // Kept in this browser so the sender can find the gift's page again (see Gifts you've sent).
    rememberSent(localStore(), { id, to: draft.to.trim(), at: Date.now(), ...(ownerKey ? { key: ownerKey } : {}) });
    // And kept under this browser's code, so the list can be brought back elsewhere. Quietly, in the background.
    void syncAfterSave(localStore());
    dispatch({ type: "sent", id });
    navigate(paths.watch(id));
  }

  const to = draft.to.trim() || "them";
  const isEmpty: Record<Step, boolean> = {
    who: false,
    letter: !draft.letter.body.trim(),
    photos: draft.photos.length + uploads.pending.length === 0,
    voice: !draft.voice,
    promises: writtenPromises(draft).length === 0,
    present: filledTickets(draft).length === 0,
    wrapping: false,
    send: false,
  };
  const optional = OPTIONAL.includes(step);
  // Worked out once per step, so the slide is not cut short by the step's own re-renders.
  if (entering.current.step !== step) {
    const before = shownStep.current;
    entering.current = {
      step,
      dir: before === null || before === step ? undefined : STEPS.indexOf(step) > STEPS.indexOf(before) ? "forward" : "back",
    };
  }
  const enter = entering.current.dir;
  const common = { draft, dispatch, errorFor, touch };

  let screen: ReactNode;
  switch (step) {
    case "who":
      screen = <WhoStep {...common} />;
      break;
    case "letter":
      screen = <LetterStep {...common} onDraft={startDraft} onStopDraft={stopDraft} />;
      break;
    case "photos":
      screen = <PhotosStep draft={draft} dispatch={dispatch} uploads={uploads} />;
      break;
    case "voice":
      screen = <VoiceStep draft={draft} dispatch={dispatch} />;
      break;
    case "promises":
      screen = <PromisesStep {...common} onDraft={startDraft} onStopDraft={stopDraft} />;
      break;
    case "present":
      screen = <PresentStep {...common} />;
      break;
    case "wrapping":
      screen = <WrappingStep {...common} />;
      break;
    case "send":
      screen = <SendStep draft={draft} uploading={uploads.pending.filter((p) => p.status !== "failed").length} onGo={(s) => moveTo(s)} onSent={sent} />;
      break;
  }

  return (
    <MotionConfig reducedMotion="user">
      <Shell>
        <div ref={root} className="mk-root flex w-full flex-1 flex-col items-center">
          {step === "who" && lastSent && (
            <div className="mb-2 mt-3 w-full max-w-[62rem]">
              <div className="mk-slip max-w-[40rem]">
                <p>Your gift for {lastSent.to.trim() || "them"} is wrapped.</p>
                <button type="button" className="mk-link" onClick={() => navigate(paths.watch(lastSent.id))}>
                  See if it's been opened
                </button>
              </div>
            </div>
          )}
          <StepFrame
            key={step}
            step={step}
            title={TITLE[step](to)}
            lead={LEAD[step]}
            optional={optional}
            onBack={stepBefore(step) ? back : undefined}
            onNext={stepAfter(step) ? next : undefined}
            nextLabel={optional && isEmpty[step] ? "Skip this" : step === "wrapping" ? "Look it over" : "Next"}
            nextDisabled={step === "letter" && drafting}
            enter={enter}
          >
            {screen}
          </StepFrame>
        </div>
      </Shell>
    </MotionConfig>
  );
}
