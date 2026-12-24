import type { SoundRecord } from "../../audio/audio";
import type { CrowdReaction, PlainSound, SoundCue } from "../../audio/cues";
import { DUCKS } from "../../audio/engine";
import type { AudioEvent } from "../../testing/audio-lab";

/** The sounds of one of the trailer's shots, `atMs` from its start, and when the shot starts in the trailer. */
export interface ShotSounds {
  readonly fromMs: number;
  readonly sounds: readonly SoundRecord[];
}

/**
 * The size of every reaction. The log says how the crowd reacted and not how strongly, and the trailer shows
 * the big moments.
 */
const REACTION_SIZE = 0.9;

/**
 * What the game asked its sound for in each shot, as one list for the offline mixer, in the order it sounds.
 * The log leaves out what doesn't change which sound plays, so a hazard is at level 1 here and a tick has
 * three seconds left.
 */
export function soundtrackOf(shots: readonly ShotSounds[]): AudioEvent[] {
  return shots
    .flatMap(({ fromMs, sounds }) => {
      let dart = 0;
      return sounds.flatMap((sound): AudioEvent[] => {
        const at = (fromMs + sound.atMs) / 1000;
        if (sound.name === "crowd-hush") return [{ at, hush: true }];
        if (sound.name === "crowd") {
          const kind: CrowdReaction["kind"] = sound.reaction ?? "cheer";
          return [{ at, react: { kind, size: REACTION_SIZE } }];
        }
        const cue = cueOf(sound, sound.name === "thunk" ? dart++ : 0);
        const duck = DUCKS[cue.name];
        return duck === undefined
          ? [{ at, cue }]
          : [
              { at, cue },
              { at, duck },
            ];
      });
    })
    .sort((a, b) => a.at - b.at);
}

function cueOf(sound: SoundRecord, dart: number): SoundCue {
  switch (sound.name) {
    case "thunk": {
      // The log's own words, which come from a cue.
      type Thunk = Extract<SoundCue, { name: "thunk" }>;
      const ring = (sound.ring ?? "miss") as Thunk["ring"];
      const surface = (sound.surface ?? "wood") as NonNullable<Thunk["surface"]>;
      return { name: "thunk", ring, dart, surface };
    }
    case "tick":
      return { name: "tick", seconds: 3 };
    case "power-dip":
      return { name: "power-dip", again: false };
    case "hazard":
      return { name: "hazard", hazard: sound.hazard ?? "", level: 1, order: 0 };
    default:
      return { name: sound.name as PlainSound };
  }
}
