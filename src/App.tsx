import { Suspense, lazy } from "react";
import { useRoute } from "./lib/router";
import { NoGiftNotice, readerOfPath } from "./views/GiftNotice";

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

export function App() {
  return (
    <Suspense fallback={<div className="scene" aria-busy="true" />}>
      <Screen />
    </Suspense>
  );
}
