import { useCallback, useEffect, useRef, useState } from "react";
import type { Wrapping } from "../../shared/gift";
import { musicBox } from "../sound";
import { previewMelody } from "./preview";

/** Plays a gift's tune on the shared music box, with a stop button's worth of state. */
export function useTunePlayer() {
  const [playing, setPlaying] = useState(false);
  const token = useRef(0);

  const stop = useCallback(() => {
    token.current++;
    musicBox.stop();
    setPlaying(false);
  }, []);

  const play = useCallback((wrapping: Wrapping) => {
    const melody = previewMelody({ wrapping });
    if (!melody) return;
    const mine = ++token.current;
    musicBox.stop();
    musicBox.setMelody(melody);
    setPlaying(true);
    void musicBox.playThrough().finally(() => {
      if (token.current === mine) setPlaying(false);
    });
  }, []);

  useEffect(
    () => () => {
      token.current++;
      musicBox.stop();
    },
    [],
  );

  return { playing, play, stop };
}
