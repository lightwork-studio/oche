import { GAME_CONTENT } from "../core/content/game";
import type { HazardState } from "../core/content/hazards";
import { LEAGUE_FINAL_HAZARDS, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { createPipeline } from "../core/effects/pipeline";
import { HUMAN_SEAT } from "../core/play/play";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { createThrowScene } from "../render/throw-scene";
import type { VenueId } from "../render/venue";
import type { SceneFactory } from "../render/view";
import { bed, STEADY, visits } from "./legs";
import { moving } from "./moments";
import { scripted } from "./scripted-input";
import { opponentAt } from "./venues";

/** A venue's own hazard, and the venue it is at home in. The board on one nail hangs in two. */
export const VENUE_HAZARDS = {
  jukebox: "back-room",
  "smoke-bank": "back-room",
  "heavy-swell": "harbour-bar",
  "iced-rings": "ski-lodge",
  "thin-air": "ski-lodge",
  spotlight: "league-final",
  "one-nail": "harbour-bar",
  "pub-sign": "back-room",
  "high-tide": "harbour-bar",
  "cuckoo-clock": "ski-lodge",
  "boom-mic": "league-final",
} as const satisfies Record<string, VenueId>;
export type VenueHazardId = keyof typeof VENUE_HAZARDS;

/** The level a hazard builds up to at `venue`. */
export function capAt(venue: VenueId): number {
  const own = PLACEHOLDER_LADDER.venues.find((v) => v.id === venue)?.hazards;
  return (own ?? LEAGUE_FINAL_HAZARDS).maxLevel;
}

/**
 * The hazard `id` in its venue, built up as far as it gets there (or to `level`), with two darts in
 * the board and the third being lined up with the hand the player has.
 */
export function atCap(id: VenueHazardId, level?: number): SceneFactory {
  const venue = VENUE_HAZARDS[id];
  const cap = capAt(venue);
  const built = level ?? cap;
  const { visitsPerLevel = 1, slipDeg = 0 } = GAME_CONTENT.get(id).effect.numbers;
  const state: HazardState = {
    visits: built * visitsPerLevel,
    level: built,
    ...(id === "one-nail" ? { hang: built * slipDeg } : {}),
  };
  return scripted(
    createThrowScene({
      venue,
      throw: { ...DEFAULT_THROW_PARAMS, scatterMm: 0 },
      seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
      effects: createPipeline([GAME_CONTENT.createEffect(id, id, { cap })]),
      hazards: [{ id, name: GAME_CONTENT.get(id).name, cap }],
      effectStates: { [id]: state },
    }),
    {
      aims: [
        { fromMs: 0, at: { x: 0, y: 103 } },
        { fromMs: 1100, at: { x: 60, y: -84 } },
        { fromMs: 1700, at: { x: 20, y: 90 } },
        // The sign is on its way over the middle by now.
        ...(id === "pub-sign" ? [{ fromMs: 1450, at: { x: -30, y: 62 } }] : []),
      ],
      throwsAtMs: id === "pub-sign" ? [700, 1600] : [700, 1400],
      breathe: { fromMs: 300, toMs: 1500 },
    },
  );
}

/**
 * A leg with every hazard, each one of the player's visits short of level 1: the player throws
 * the visit that builds them up, and one more after the rival's. In the Ski Lodge, or with `moved` in
 * the League Final, which the leg moves to from the Back Room right after it starts.
 */
export function buildingUp(moved = false): SceneFactory {
  const cap = 4;
  const all = GAME_CONTENT.ofKind("hazard").map(({ id, name }) => ({
    info: { id, name, cap },
    effect: GAME_CONTENT.createEffect(id, id, { cap, visitsPerLevel: 2 }),
  }));
  const leg = {
    effects: createPipeline(all.map((h) => h.effect)),
    hazards: all.map((h) => h.info),
    effectStates: Object.fromEntries(
      all.map(({ effect }) => [effect.id, { ...(effect.initialState as HazardState), visits: 1 }]),
    ),
  };
  const venue = "ski-lodge";
  const scene = moved
    ? moving("league-final", leg)
    : createThrowScene({
        venue,
        throw: STEADY,
        seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
        ...leg,
      });
  return scripted(scene, {
    aims: [{ fromMs: 0, at: { x: 0, y: 103 } }],
    throwsAtMs: [500, 1000, 1500, 8500, 9000, 9500],
  });
}

/**
 * A short leg the player checks out in the visit that would build its hazard up: 121, on the treble
 * 20, the treble 15 and the double 8.
 */
export function checkedOut(): SceneFactory {
  const [id, venue, cap] = ["heavy-swell", "harbour-bar", 3] as const;
  const effect = GAME_CONTENT.createEffect(id, id, { cap, visitsPerLevel: 2 });
  return scripted(
    createThrowScene({
      venue,
      throw: STEADY,
      seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
      match: { startScore: 301 },
      history: visits("T20 T20 T20 | S20 S5 S1"),
      effects: createPipeline([effect]),
      hazards: [{ id, name: GAME_CONTENT.get(id).name, cap }],
      effectStates: { [id]: { ...(effect.initialState as HazardState), visits: 1 } },
    }),
    {
      aims: [
        { fromMs: 0, at: bed("T20").aim },
        { fromMs: 800, at: bed("T15").aim },
        { fromMs: 1300, at: bed("D8").aim },
      ],
      throwsAtMs: [500, 1000, 1500],
    },
  );
}

/** The hazard `id` at the start of a leg, when the HUD says what it does. */
export function introduced(id: VenueHazardId): SceneFactory {
  return atCap(id, 0);
}
