/**
 * When the 3D table cannot be drawn: the scene could not get a drawing
 * context (a busy or reset graphics card, too many pages using it), or the
 * browser took the context away. The flat parcel is the last resort, not a
 * one-way door: the 3D one is tried again.
 */
export const RECOVERY = {
  /** A lost context this long shows the flat parcel instead of an empty space. */
  flatAfterMs: 400,
  /** A lost context not given back by then is let go, and a new scene made. */
  rebuildAfterMs: 4000,
  /** Waits before each new try after a scene could not be made; then only on the next change. */
  retryMs: [1000, 3000, 8000] as readonly number[],
};

/**
 * Whether a drawing context can be had right now, asked of a throwaway
 * canvas so a page showing the flat parcel does not blink while it asks.
 */
export function canDraw3D(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2");
    if (!gl) return false;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return true;
  } catch {
    return false;
  }
}
