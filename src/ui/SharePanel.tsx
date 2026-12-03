import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface SharePanelProps {
  url: string;
  title: string;
  body: string;
  copyLabel: string;
}

/** A link to hand to someone, with a code to scan from another device. */
export function SharePanel({ url, title, body, copyLabel }: SharePanelProps) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#1B1A17", light: "#FBF7F0" } })
      .then((data) => {
        if (alive) setQr(data);
      })
      .catch(() => {
        // The link itself still works without the code.
      });
    return () => {
      alive = false;
    };
  }, [url]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="sheet flex w-full items-center gap-4 px-4 py-4" aria-label={title}>
      {qr && <img src={qr} alt="Code to scan to open the link on another device" className="size-24 shrink-0 rounded" />}
      <div className="min-w-0 flex-1">
        <h2 className="font-display text-lg leading-tight">{title}</h2>
        <p className="mt-0.5 text-sm opacity-75">{body}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <button type="button" className="btn btn-ink min-h-11 px-4 py-1.5 text-sm" onClick={copy}>
            {copied ? "Link copied" : copyLabel}
          </button>
          <a
            className="btn min-h-11 px-4 py-1.5 text-sm ring-1 ring-ink/30"
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            Open it here
          </a>
        </div>
      </div>
    </section>
  );
}
