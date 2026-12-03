import { describe, expect, it } from "vitest";
import { canShareNatively, mailtoHref, shareData, shareMessage, shareNatively, whatsappHref } from "../../src/ui/shareMessage";

const URL_ = "https://tear-here.netlify.app/g/abcdefghjk";

describe("shareMessage", () => {
  it("names them, carries the link, and says nothing loudly", () => {
    const m = shareMessage({ to: "Mira", from: "Sam", url: URL_ });
    expect(m.line).toBe("Mira, I've wrapped a little something for you. Open it when you have a quiet moment.");
    expect(m.text).toBe(`${m.line}\n${URL_}`);
    expect(m.body).toBe(`Hi Mira,\n\nI've wrapped a little something for you. Open it when you have a quiet moment.\n\n${URL_}\n\nSam`);
    for (const words of [m.line, m.text, m.subject, m.body]) expect(words).not.toContain("!");
  });

  it("says when a time-locked gift opens", () => {
    const m = shareMessage({ to: "Mira", from: "Sam", url: URL_, opensOn: "on Friday 25 December at 09:00" });
    expect(m.line).toContain("It opens on Friday 25 December at 09:00, so keep this link until then.");
  });

  it("offers the link again once it has been opened", () => {
    const m = shareMessage({ to: "Mira", from: "Sam", url: URL_, again: true });
    expect(m.line).toBe("Mira, here is the link to your gift again, for whenever you want to go back to it.");
    expect(m.subject).toBe("The link to your gift");
    expect(m.body.startsWith("Hi Mira,\n\nHere is the link")).toBe(true);
  });

  it("reads well without names", () => {
    const m = shareMessage({ to: "  ", from: "", url: URL_ });
    expect(m.line.startsWith("I've wrapped")).toBe(true);
    expect(m.body.startsWith("Hi,\n")).toBe(true);
    expect(m.body.endsWith(URL_)).toBe(true);
  });
});

describe("links out", () => {
  const m = shareMessage({ to: "Zoë & co", from: "Sam", url: `${URL_}?x=1&y=2` });

  it("opens WhatsApp with the whole message, link included, safely encoded", () => {
    const href = whatsappHref(m);
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    expect(new globalThis.URL(href).searchParams.get("text")).toBe(m.text);
  });

  it("opens an email with subject and body and no address filled in", () => {
    const href = mailtoHref(m);
    expect(href.startsWith("mailto:?subject=")).toBe(true);
    const params = new URLSearchParams(href.slice("mailto:?".length));
    expect(params.get("subject")).toBe(m.subject);
    expect(params.get("body")).toBe(m.body);
    expect(params.get("body")).toContain("&y=2");
  });

  it("gives the share menu the link apart from the words", () => {
    expect(shareData(m, URL_)).toEqual({ title: m.subject, text: m.line, url: URL_ });
  });
});

describe("canShareNatively", () => {
  const data = { url: URL_ };
  it("is false without a share menu", () => {
    expect(canShareNatively(data, {} as Navigator)).toBe(false);
    expect(canShareNatively(data, undefined)).toBe(false);
  });
  it("asks canShare where it exists", () => {
    const share = async () => {};
    expect(canShareNatively(data, { share, canShare: () => true } as unknown as Navigator)).toBe(true);
    expect(canShareNatively(data, { share, canShare: () => false } as unknown as Navigator)).toBe(false);
    expect(canShareNatively(data, { share, canShare: () => { throw new Error("no"); } } as unknown as Navigator)).toBe(false);
  });
  it("trusts share alone where canShare is missing", () => {
    expect(canShareNatively(data, { share: async () => {} } as unknown as Navigator)).toBe(true);
  });
});

describe("shareNatively", () => {
  const data = { url: URL_ };
  const nav = (share: () => Promise<void>) => ({ share }) as unknown as Navigator;

  it("says shared when the menu finished", async () => {
    expect(await shareNatively(data, nav(async () => {}))).toBe("shared");
  });
  it("treats closing the menu as a cancel, not a failure", async () => {
    const abort = Object.assign(new Error("closed"), { name: "AbortError" });
    expect(await shareNatively(data, nav(() => Promise.reject(abort)))).toBe("cancelled");
  });
  it("says failed for anything else", async () => {
    const denied = Object.assign(new Error("denied"), { name: "NotAllowedError" });
    expect(await shareNatively(data, nav(() => Promise.reject(denied)))).toBe("failed");
  });
});
