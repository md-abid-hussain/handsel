import "./page-turn.css";
import { Component, Suspense, lazy, type ReactNode } from "react";
import { useRoute } from "./lib/router";
import { GiftNotice, NoGiftNotice, readerOfPath } from "./views/GiftNotice";

// Each screen loads on its own, so the giver's page never waits on the
// paper engine and a problem in one screen cannot take down the others.
const Landing = lazy(() => import("./views/Landing").then((m) => ({ default: m.Landing })));
const OpenView = lazy(() => import("./views/OpenView").then((m) => ({ default: m.OpenView })));
const MakeView = lazy(() => import("./make").then((m) => ({ default: m.MakeView })));
const SentView = lazy(() => import("./views/SentView").then((m) => ({ default: m.SentView })));
const GiverView = lazy(() => import("./views/GiverView").then((m) => ({ default: m.GiverView })));

function Screen() {
  const route = useRoute();
  switch (route.name) {
    case "home":
      return <Landing />;
    case "make":
      return <MakeView />;
    case "sent":
      return <SentView />;
    case "open":
      return <OpenView key={route.id} id={route.id} />;
    case "watch":
      return <GiverView key={route.id} id={route.id} />;
    case "missing":
      // An address the app does not recognise: a mistyped gift link or sender's page, or anything else.
      return <NoGiftNotice reader={readerOfPath(window.location.pathname)} />;
  }
}

/**
 * A page that cannot load (its code failed to arrive: a dropped connection,
 * or a page left open across a new version of the site) or that breaks
 * while drawing gets a plain message and a way to try again, never a blank
 * screen. Reloading fetches the page's code afresh; work in the make flow is
 * kept in the tab, so nothing is lost.
 */
class PageTrouble extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error(error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <GiftNotice
        title="This page didn't load"
        action={
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            Try again
          </button>
        }
      >
        Check your connection, then try again. Anything you were making is kept.
      </GiftNotice>
    );
  }
}

export function App() {
  const route = useRoute();
  return (
    // A new address starts with a clean slate.
    <PageTrouble key={route.name === "open" || route.name === "watch" ? `${route.name}:${route.id}` : route.name}>
      <Suspense fallback={<div className="scene" aria-busy="true" />}>
        <Screen />
      </Suspense>
    </PageTrouble>
  );
}
