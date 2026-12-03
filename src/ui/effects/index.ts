/**
 * Small reusable effects, all in the app's own paper-and-lamplight look.
 * Importing from here also loads their CSS (backdrops.css, effects.css).
 */
import "./backdrops.css";
import "./effects.css";
import "./tablefx.css";

export {
  BACKDROP_NAME,
  DEFAULT_BACKDROP,
  applyBackdrop,
  backdropOrDefault,
  centreOf,
  revealBackdrop,
  revealRadius,
  useBackdrop,
} from "./backdrop";
export { LabelCursor, type LabelCursorProps } from "./LabelCursor";
export { InkUnderline, type InkUnderlineProps } from "./InkUnderline";
export { findPhrase, mergeLines, underlinePaths, type LineBox } from "./underline";
export { useLamplight } from "./lamplight";
export { clamp, useFinePointer, useMediaQuery } from "./pointer";
