import { StrictMode, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Logo, LogoMark } from "../Logo";
import { MarkH, MarkTorn } from "./candidates";
import "../../styles/index.css";
import "./preview.css";

type MarkView = ComponentType<{ size: number; tone?: "colour" | "mono" }>;

const Chosen: MarkView = ({ size, tone }) => (
  <LogoMark size={size} tone={tone === "mono" ? "mono" : "felt"} lively={size >= 32} />
);

const IDEAS: { key: string; name: string; why: string; Mark: MarkView }[] = [
  {
    key: "a",
    name: "A. The parcel, tied (my pick)",
    why: "It is the thing the app hands over: a whole box in three faces with the bow on top, so it reads as a present even at 16 px, and it has the most depth.",
    Mark: Chosen,
  },
  {
    key: "b",
    name: "B. The H strap",
    why: "Two straps and a band make a quiet H on the front; clever up close, but at 16 px it reads as a grid and the bow gets lost.",
    Mark: MarkH,
  },
  {
    key: "c",
    name: "C. The torn corner",
    why: "A corner of paper torn back over something gold: the app's best moment, but it reads as damage before it reads as a gift, and needs size to work.",
    Mark: MarkTorn,
  },
];

/** The mark drawn into a real 16×16 bitmap, then blown up, to see what a browser tab shows. */
function Pixels({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const svg = host.current?.querySelector("svg");
    const canvas = out.current;
    if (!svg || !canvas) return;
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", "16");
    copy.setAttribute("height", "16");
    copy.style.color = getComputedStyle(host.current!).color;
    const img = new Image();
    img.onload = () => {
      const small = document.createElement("canvas");
      small.width = small.height = 16;
      small.getContext("2d")!.drawImage(img, 0, 0, 16, 16);
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(small, 0, 0, canvas.width, canvas.height);
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(copy.outerHTML.replaceAll("currentColor", copy.style.color))}`;
  });
  return (
    <figure className="pv-pixels">
      <div ref={host} hidden>
        {children}
      </div>
      <canvas ref={out} width={96} height={96} />
      <figcaption>16 px, ×6</figcaption>
    </figure>
  );
}

function Strip({ Mark, tone }: { Mark: MarkView; tone?: "colour" | "mono" }) {
  return (
    <div className="pv-strip">
      <Mark size={16} tone={tone} />
      <Mark size={32} tone={tone} />
      <Mark size={64} tone={tone} />
      <Pixels>
        <Mark size={16} tone={tone} />
      </Pixels>
    </div>
  );
}

function Preview() {
  return (
    <div className="pv">
      <header className="pv-head">
        <Logo size={48} tone="felt" tagline lively />
        <p>
          Three ideas for the mark, the chosen one first. Each is shown large, then at 16, 32 and 64 px, then as the
          16 px bitmap a browser tab really draws. Top row on the felt, middle on cream paper, bottom in one colour.
        </p>
      </header>

      <section className="pv-ideas">
        {IDEAS.map(({ key, name, why, Mark }) => (
          <article key={key} className="pv-idea">
            <h2>{name}</h2>
            <p>{why}</p>
            <div className="pv-big felt">
              <Mark size={200} />
            </div>
            <div className="pv-row felt">
              <Strip Mark={Mark} />
            </div>
            <div className="pv-row cream">
              <Strip Mark={Mark} />
            </div>
            <div className="pv-row cream ink">
              <Strip Mark={Mark} tone="mono" />
            </div>
            <div className="pv-row felt">
              <Strip Mark={Mark} tone="mono" />
            </div>
          </article>
        ))}
      </section>

      <section className="pv-section">
        <h2>The wordmark</h2>
        <p>
          "Handsel" in Caprasimo, the face of every heading in the app; "a little something" in Caveat, the hand the
          gift tags are written in, as if added on the tag.
        </p>
        <div className="pv-words felt">
          <Logo size={72} tone="felt" tagline lively />
          <Logo size={40} tone="felt" tagline lively />
          <Logo size={32} tone="felt" lively />
        </div>
        <div className="pv-words cream">
          <Logo size={72} tone="paper" tagline lively />
          <Logo size={40} tone="paper" tagline lively />
          <Logo size={32} tone="paper" lively />
        </div>
        <div className="pv-words cream ink">
          <Logo size={72} tone="mono" tagline />
          <Logo size={32} tone="mono" />
        </div>
      </section>

      <section className="pv-section">
        <h2>In the header, at 32 px</h2>
        <p>As it would replace the "Tear Here" text in the top bar (phase 2). Hover it.</p>
        <div className="pv-bar felt">
          <a href="#top" className="pv-home">
            <Logo size={30} tone="felt" lively />
          </a>
          <span className="pv-pill">Sound on</span>
        </div>
      </section>

      <section className="pv-section">
        <h2>public/logo.svg and public/favicon.svg, as files</h2>
        <div className="pv-files">
          <div className="cream pv-compare">
            <img src="/logo.svg" width={375} alt="Handsel: a little something" />
            <span className="pv-note">logo.svg, above the same logo set live in the page:</span>
            <Logo size={100} tone="paper" tagline />
          </div>
          <div className="cream pv-compare">
            <span className="pv-note">favicon.svg at 16 and 32 px:</span>
            <span className="pv-strip">
              <img src="/favicon.svg" width={16} height={16} alt="" />
              <img src="/favicon.svg" width={32} height={32} alt="" />
            </span>
            <span className="pv-note">The full mark at 512 px, as for a share image:</span>
            <LogoMark size={512} tone="paper" title="Handsel" />
          </div>
        </div>
      </section>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
