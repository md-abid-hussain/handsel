import { useId } from "react";
import type { PhotosObject, VoiceObject } from "../../../shared/gift";

/**
 * A plain card for the kinds of object that are not drawn yet (photographs,
 * a voice note): its title and what it is. Stands in until the real ones
 * are built.
 */
export function Placeholder({ object, preview }: { object: PhotosObject | VoiceObject; preview: boolean }) {
  const titleId = useId();
  const kind = object.type === "photos" ? "Photos" : "Voice note";
  const detail =
    object.type === "photos"
      ? `${object.photos.length} ${object.photos.length === 1 ? "photograph" : "photographs"}`
      : `${Math.round(object.seconds)} seconds`;
  return (
    <article className="gobj-placeholder" data-preview={preview || undefined} aria-labelledby={titleId}>
      <p className="gobj-placeholder-kind">{kind}</p>
      <h2 id={titleId} className="font-display">
        {object.title.trim() || kind}
      </h2>
      <p className="gobj-placeholder-detail">{detail}</p>
    </article>
  );
}
