/**
 * Crank maths for the music box: pointer angles, the turn between two of
 * them (wrapping at ±180°), and how far that turn moves the tune.
 * Pure: no DOM, no audio.
 */

/** Normalised music-box distance one full turn of the crank plays (see MusicBox.crank). */
export const CRANK_DISTANCE_PER_TURN = 0.5;

/** Pointer moves closer than this to the pivot (CSS px) give a jumpy angle, so they are skipped. */
export const CRANK_DEAD_ZONE = 10;

/** Angle of a point around a pivot, in degrees, -180 to 180, clockwise on screen (y points down). */
export function pointerAngle(x: number, y: number, cx: number, cy: number): number {
  return (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
}

/**
 * The turn from one angle to the next, in degrees, taking the short way
 * round: always in (-180, 180]. Positive is clockwise on screen.
 */
export function angleDelta(prev: number, next: number): number {
  const d = (((next - prev) % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}

/** Music-box distance for a turn of the crank, in either direction. */
export function crankDistance(deltaDegrees: number): number {
  if (!Number.isFinite(deltaDegrees)) return 0;
  return (Math.abs(deltaDegrees) / 360) * CRANK_DISTANCE_PER_TURN;
}

/**
 * How fast the hold-to-play button turns the crank, in turns per second, so
 * the tune plays at its own tempo. `beatDistance` is the distance per beat.
 */
export function holdTurnsPerSecond(bpm: number, beatDistance: number): number {
  if (!(bpm > 0) || !(beatDistance > 0)) return 0;
  return ((bpm / 60) * beatDistance) / CRANK_DISTANCE_PER_TURN;
}

/** Wraps any angle in degrees into [0, 360). */
export function wrapDegrees(a: number): number {
  return ((a % 360) + 360) % 360;
}

/**
 * A gate that opens at most once per `intervalMs`. Call it with the current
 * time; it answers whether to go ahead now.
 */
export function createThrottle(intervalMs: number): (now: number) => boolean {
  let last = -Infinity;
  return (now) => {
    if (now - last < intervalMs) return false;
    last = now;
    return true;
  };
}
