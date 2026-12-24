import { type GearLine, gearLines, STYLES } from "../core/content/styles";
import { NEW_PROFILE, type Profile } from "../core/meta/profile";
import { progressOf } from "../core/meta/stats";
import { UNLOCKS } from "../core/meta/unlocks";
import { type HudNight, nightOf } from "./night-model";
import { goalOf, styleRecord } from "./progress-model";

/**
 * What the player picks for a new run, as plain data: the night and the hints (`night-model.ts`), and the
 * starting styles, a card each, in the game's order. `style-panel.ts` only draws it.
 */

/** What the screen needs from the run. */
export interface HudStylesInput {
  /** The ID of the style offered first: the one of the player's last run. */
  readonly last: string;
  /** The IDs of those the player can start with. */
  readonly open: readonly string[];
  /** The player's profile, or null when the run doesn't count towards one. */
  readonly profile: Profile | null;
  /** The ID of the difficulty tier picked so far, and whether the hints are on. */
  readonly tier: string;
  readonly hints: boolean;
}

export interface HudStyles {
  readonly kind: "style";
  readonly title: string;
  readonly line: string;
  readonly night: HudNight;
  readonly cards: readonly HudStyleCard[];
}

export interface HudStyleCard {
  readonly id: string;
  /** The key that picks it. */
  readonly key: string;
  /** The band over the card: `Last used`, once a run was started with it, `Yours` or `Locked`. */
  readonly tag: string;
  readonly name: string;
  readonly about: string;
  /** What it does: what helps, then what it costs. */
  readonly lines: readonly GearLine[];
  /** Whether it is the one offered first, which has the focus as the screen opens. */
  readonly first: boolean;
  /** What opens it and how far the player is, or null when it is open. */
  readonly lock: {
    readonly how: string;
    /** `120 of 300`. */
    readonly progress: string;
    /** From 0 to 1, for the bar. */
    readonly fraction: number;
  } | null;
  /** The runs won with it: `2 of 9 runs won`, or null before the first. */
  readonly record: string | null;
  /** All of it in words, for a screen reader. */
  readonly label: string;
}

export function stylesOf({ last, open, profile, tier, hints }: HudStylesInput): HudStyles {
  const lockOf = (id: string): HudStyleCard["lock"] => {
    const unlock = UNLOCKS.find((u) => u.kind === "style" && u.id === id);
    if (unlock === undefined || open.includes(id)) return null;
    const at = progressOf(profile ?? NEW_PROFILE, unlock.condition);
    const { how, progress, fraction } = goalOf(id, "", unlock.how, false, at);
    return { how, progress, fraction };
  };
  return {
    kind: "style",
    title: "Which night, which darts?",
    line: "Set the night, then pick your darts to start. Both stay for the whole run.",
    night: nightOf(tier, hints),
    cards: STYLES.map(({ id, name, about, gear }, i) => {
      const lock = lockOf(id);
      const lines = gearLines(gear);
      const won = profile === null ? null : styleRecord(profile, id);
      const record = won === null ? null : `${won} runs won`;
      const first = id === last;
      const used = profile !== null && profile.totals.runs > 0 && profile.style === id;
      const tag = lock !== null ? "Locked" : first && used ? "Last used" : "Yours";
      const words = [
        `${name}, ${tag.toLowerCase()}`,
        ...lines.map((l) => l.text),
        ...(lock === null ? [] : [`To unlock: ${lock.how}, ${lock.progress}`]),
        ...(record === null ? [] : [record]),
      ];
      return {
        id,
        key: String(i + 1),
        tag,
        name,
        about,
        lines,
        first,
        lock,
        record,
        label: `${words.join(". ")}.`,
      };
    }),
  };
}
