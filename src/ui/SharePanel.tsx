import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { canShareNatively, mailtoHref, shareData, shareMessage, shareNatively, whatsappHref } from "./shareMessage";

interface SharePanelProps {
  url: string;
  title: string;
  body: string;
  copyLabel: string;
  /** Who the gift is for and who made it: the message that goes with the link names them. */
  to: string;
  from: string;
  /** For a time-locked gift, when it opens, already written out. */
  opensOn?: string | null;
  /** They have opened it already: the message offers the link again. */
  again?: boolean;
}

/** On the paper sheet the lamp-gold focus ring is too faint; navy reads. */
const RING = "focus-visible:outline-navy";
const BUTTON = `btn ${RING} min-h-11 w-full px-4 py-2 text-sm`;
const QUIET = `${BUTTON} bg-white/60 ring-1 ring-ink/30 hover:bg-white`;

/**
 * A link to hand to someone: copied, sent through WhatsApp or email or the
 * device's own share menu, or scanned from another device.
 */
export function SharePanel({ url, title, body, copyLabel, to, from, opensOn, again = false }: SharePanelProps) {
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [status, setStatus] = useState("");
  const [canShare, setCanShare] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const timer = useRef(0);

  const message = useMemo(() => shareMessage({ to, from, url, opensOn, again }), [to, from, url, opensOn, again]);
  const data = useMemo(() => shareData(message, url), [message, url]);

  // Known only in the browser, and only after it has drawn once, so the first
  // picture never shows a button that then vanishes the other way.
  useEffect(() => setCanShare(canShareNatively(data)), [data]);

  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#1B1A17", light: "#FBF7F0" } })
      .then((dataUrl) => {
        if (alive) setQr(dataUrl);
      })
      .catch(() => {
        // The link itself still works without the code.
      });
    return () => {
      alive = false;
    };
  }, [url]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    if (copyFailed) linkField.current?.select();
  }, [copyFailed]);

  function say(text: string, forMs = 0) {
    window.clearTimeout(timer.current);
    setStatus(text);
    if (forMs) timer.current = window.setTimeout(() => setStatus(""), forMs);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setCopied(true);
      say("Link copied. Paste it wherever you talk to them.", 4000);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
      setCopyFailed(true);
      say("This browser wouldn't copy it. The link is selected below: copy it from there.");
    }
  }

  async function share() {
    const outcome = await shareNatively(data);
    if (outcome === "shared") say("Done. This page will show when they open it.", 5000);
    else if (outcome === "cancelled") say("Not sent. The link is here whenever you're ready.", 4000);
    else say("The share menu didn't open here. Copy the link or use one of the other buttons.");
  }

  // Two to a row; an odd one out takes the whole row.
  const others = 3 + (canShare ? 1 : 0);
  const lastWide = others % 2 === 1 ? "col-span-2" : "";

  return (
    <section className="sheet w-full px-4 py-4 sm:px-5" aria-label={title}>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="font-display text-lg leading-tight">{title}</h2>
          <p className="mt-0.5 text-sm opacity-75">{body}</p>
        </div>
        {qr && (
          <img
            src={qr}
            alt="Code to scan to open the link on another device"
            className="size-20 shrink-0 rounded sm:size-24"
          />
        )}
      </div>

      <div className="mt-3.5 grid grid-cols-2 gap-2">
        <button type="button" className={`${BUTTON} btn-ink col-span-2`} onClick={copy}>
          {copied ? "Link copied" : copyLabel}
        </button>
        {canShare && (
          <button type="button" className={QUIET} onClick={share}>
            Other apps
          </button>
        )}
        <a className={QUIET} href={whatsappHref(message)} target="_blank" rel="noreferrer">
          WhatsApp
        </a>
        <a className={QUIET} href={mailtoHref(message)}>
          Email
        </a>
        <a className={`${QUIET} ${lastWide}`} href={url} target="_blank" rel="noreferrer">
          Open it here
        </a>
      </div>

      {copyFailed && (
        <label className="mt-3 block text-sm">
          <span className="sr-only">The gift link</span>
          <input
            ref={linkField}
            className={`field ${RING} font-mono text-[0.8rem]`}
            readOnly
            value={url}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      )}

      <p className="mt-2 text-sm empty:mt-0" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
