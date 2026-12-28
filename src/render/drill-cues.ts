import { type Drill, pressureOn } from "../core/career/drills/drill";
import type { PlayEvent } from "../core/play/play";
import { careerCues } from "./career-cues";
import { type Cues, HIT_STOP_MS } from "./juice";

/**
 * How a drill is called and heard. Where the visits are what counts (the 20, 121, a practice match) there is
 * the caller of a match. Everywhere else a dart that went where it was asked to is called by itself, and in
 * Pressure Practice the room lets the player know what it thinks of every single one.
 */
export function drillCues(
  cues: Cues,
  events: readonly PlayEvent[],
  at: {
    readonly drill: Drill;
    /** For each dart at the board, whether it went in (`wentIn`). */
    readonly good: readonly boolean[];
    /** How strongly a beat of the player's heart is felt that began in this step, or 0 for none. */
    readonly heart: number;
  },
): Cues {
  const { drill, good, heart } = at;
  const { kind } = drill;
  const crowd = drill.match.setup.stage.crowd;
  const called = careerCues(cues, events, [], { crowd, bull: false, heart });
  if (kind === "practice-match" || kind === "one-two-one" || kind === "hundred-at-twenty") {
    return called;
  }
  const quiet: Cues = { ...called, callout: null, madeBy: null, hitStopMs: 0, crowd: null };
  const landed = events.find((e) => e.type === "landed");
  if (landed?.type !== "landed") return quiet;
  const { hit } = landed.dart;
  if (kind === "long-breath") {
    return hit.ring === "bull"
      ? { ...quiet, callout: { text: "BULLSEYE", tone: "bull", you: true } }
      : quiet;
  }
  const went = good.at(-1) === true;
  const double = kind === "clock" ? null : `DOUBLE ${hit.segment}`;
  return {
    ...quiet,
    callout: went && double !== null ? { text: double, tone: "treble", you: true } : null,
    hitStopMs: went && double !== null ? HIT_STOP_MS.hit : 0,
    crowd:
      kind !== "pressure"
        ? null
        : went
          ? { kind: "cheer", size: 0.25 + 0.45 * pressureOn(drill) }
          : { kind: "groan", size: 0.1 + 0.3 * pressureOn(drill) },
  };
}
