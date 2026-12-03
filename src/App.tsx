import { Suspense, lazy } from "react";
import { navigate, useRoute } from "./lib/router";
import { Shell } from "./ui/Shell";

// Each screen loads on its own, so the giver's page never waits on the
// paper engine and a problem in one screen cannot take down the others.
const Landing = lazy(() => import("./views/Landing").then((m) => ({ default: m.Landing })));
const OpenView = lazy(() => import("./views/OpenView").then((m) => ({ default: m.OpenView })));
const MakeView = lazy(() => import("./make").then((m) => ({ default: m.MakeView })));
const GiverView = lazy(() => import("./views/GiverView").then((m) => ({ default: m.GiverView })));

function Screen() {
  const route = useRoute();
  switch (route.name) {
    case "home":
      return <Landing />;
    case "make":
      return <MakeView />;
    case "open":
      return <OpenView key={route.id} id={route.id} />;
    case "watch":
      return <GiverView key={route.id} id={route.id} />;
    case "missing":
      return (
        <Shell>
          <div className="flex flex-1 flex-col items-center justify-center text-center">
            <h1 className="font-display text-3xl">There's no gift at this address</h1>
            <p className="mt-3 max-w-[32ch] text-cream/80">
              The link may be mistyped. Ask whoever sent it to share it again.
            </p>
            <button type="button" className="btn btn-primary mt-6" onClick={() => navigate("/")}>
              Go to the start
            </button>
          </div>
        </Shell>
      );
  }
}

export function App() {
  return (
    <Suspense fallback={<div className="scene" aria-busy="true" />}>
      <Screen />
    </Suspense>
  );
}
