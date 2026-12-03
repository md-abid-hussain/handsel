/**
 * Photos and the voice note: making a photo small enough to send, sending a
 * file with its progress, and choosing a recording format the browser has.
 * The pure parts (sizes, formats, what a refusal means) run in Node tests.
 */
import { GIFT_API, GIFT_LIMITS, type MediaKind } from "../../shared/gift";
import { isMock } from "./api";

/** Longest edge of a photo after it has been made smaller, px. */
export const PHOTO_EDGE = 1600;

/** The largest size with the same shape that fits inside `edge` by `edge`. Never larger than the original. */
export function fitWithin(width: number, height: number, edge: number): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, edge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The qualities and sizes to try, best first, until a photo fits the size cap. */
export function encodePlan(edge = PHOTO_EDGE): Array<{ edge: number; quality: number }> {
  const plan: Array<{ edge: number; quality: number }> = [];
  for (const size of [edge, Math.round(edge * 0.8), Math.round(edge * 0.62), Math.round(edge * 0.45)]) {
    for (const quality of [0.86, 0.76, 0.64]) plan.push({ edge: size, quality });
  }
  return plan;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/**
 * Turns any picture the browser can read into a JPEG within the size cap:
 * turned the right way up, no larger than PHOTO_EDGE, and without the
 * location and camera details a phone writes into its photos.
 */
export async function preparePhoto(file: Blob, maxBytes: number = GIFT_LIMITS.photoBytes): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    let smallest: Blob | null = null;
    for (const step of encodePlan()) {
      const size = fitWithin(bitmap.width, bitmap.height, step.edge);
      if (canvas.width !== size.width || canvas.height !== size.height) {
        canvas.width = size.width;
        canvas.height = size.height;
        // JPEG has no transparency: put white paper behind a cut-out.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, size.width, size.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      }
      const blob = await toBlob(canvas, step.quality);
      if (!blob) continue;
      if (blob.size <= maxBytes) return blob;
      if (!smallest || blob.size < smallest.size) smallest = blob;
    }
    if (smallest && smallest.size <= maxBytes) return smallest;
    throw new Error("too large");
  } finally {
    bitmap.close();
  }
}

export type UploadProblem = "too_large" | "unsupported" | "busy" | "offline" | "server" | "unreadable";

export type UploadResult = { ok: true; key: string } | { ok: false; problem: UploadProblem };

/** What the server's answer to an upload means. */
export function uploadProblem(status: number): UploadProblem {
  if (status === 413) return "too_large";
  if (status === 415 || status === 400) return "unsupported";
  if (status === 429) return "busy";
  return "server";
}

export const PHOTO_PROBLEM: Record<UploadProblem, string> = {
  too_large: "This photo is too large to send, even made smaller. Try another one.",
  unsupported: "This kind of picture can't be used. Try a JPEG or PNG.",
  busy: "Too many uploads right now. Wait a minute, then try again.",
  offline: "That didn't reach us. Check your connection and try again.",
  server: "That didn't upload. Try again in a moment.",
  unreadable: "This file couldn't be read as a picture. Try another one.",
};

export const VOICE_PROBLEM: Record<UploadProblem, string> = {
  too_large: "The recording is too large to send. Record a shorter one.",
  unsupported: "This browser's recordings can't be used here. Try another browser.",
  busy: "Too many uploads right now. Wait a minute, then try again.",
  offline: "That didn't reach us. Check your connection and try again.",
  server: "That didn't upload. Try again in a moment.",
  unreadable: "The recording came out empty. Try again.",
};

/** "audio/webm;codecs=opus" as the plain type the server checks: "audio/webm". */
export function baseType(mime: string): string {
  return mime.split(";")[0]?.trim().toLowerCase() ?? "";
}

function mockKey(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let key = "";
  for (let i = 0; i < 24; i++) key += alphabet[Math.floor(Math.random() * alphabet.length)];
  return key;
}

/** Sends a photo or recording, reporting how much has gone (0 to 1). */
export function uploadMedia(
  kind: MediaKind,
  blob: Blob,
  options: { onProgress?: (sent: number) => void; signal?: AbortSignal } = {},
): Promise<UploadResult> {
  const { onProgress, signal } = options;
  if (isMock()) {
    return new Promise((resolve) => {
      let sent = 0;
      const timer = window.setInterval(() => {
        sent = Math.min(1, sent + 0.2);
        onProgress?.(sent);
        if (sent >= 1) {
          window.clearInterval(timer);
          resolve({ ok: true, key: mockKey() });
        }
      }, 140);
      signal?.addEventListener("abort", () => window.clearInterval(timer), { once: true });
    });
  }
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${GIFT_API.uploads}?kind=${kind}`);
    xhr.setRequestHeader("Content-Type", baseType(blob.type) || "application/octet-stream");
    xhr.responseType = "text";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () => resolve({ ok: false, problem: "offline" });
    xhr.onabort = () => resolve({ ok: false, problem: "offline" });
    xhr.onload = () => {
      if (xhr.status === 201 || xhr.status === 200) {
        try {
          const body = JSON.parse(xhr.responseText) as { key?: unknown };
          if (typeof body.key === "string" && /^[a-z0-9]{16,40}$/.test(body.key)) {
            resolve({ ok: true, key: body.key });
            return;
          }
        } catch {
          // Falls through to a server problem.
        }
        resolve({ ok: false, problem: "server" });
        return;
      }
      resolve({ ok: false, problem: uploadProblem(xhr.status) });
    };
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

/** Recording formats the server takes, best first. */
export const RECORDING_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"] as const;

/** The first recording format this browser can make, or null when it can make none of them. */
export function pickRecordingType(isSupported: (type: string) => boolean): string | null {
  return RECORDING_TYPES.find((type) => isSupported(type)) ?? null;
}

/** Files shown from this device while they upload and after, by media key, so nothing is fetched back needlessly. */
const local = new Map<string, string>();

export function rememberLocal(key: string, url: string): void {
  local.set(key, url);
}

/** Where to show or play a photo or recording from. */
export function mediaUrl(key: string): string {
  return local.get(key) ?? GIFT_API.media(key);
}

/** 45 as "0:45". */
export function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
