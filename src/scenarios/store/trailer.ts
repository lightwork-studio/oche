/**
 * The trailer's shot list, in order. `pnpm store:trailer` plays each shot frame by frame with the test hook's
 * clock and joins them. docs/store/trailer.md says what each is there for.
 *
 * This file has no imports from the game, since the script reads it in Node.
 */
export interface TrailerShot {
  readonly name: string;
  /** The scenario it plays, and the seed when it isn't "1". */
  readonly scenario: string;
  readonly seed?: string;
  /** How much of the scenario passes before the shot starts, in milliseconds. */
  readonly fromMs: number;
  /** How long the shot is. */
  readonly ms: number;
}

/** What the cards between the shots say. */
export const TRAILER_CARDS: readonly { readonly name: string; readonly text: string }[] = [
  { name: "trailer-card-goal", text: "Finish on a double." },
  { name: "trailer-card-gold", text: "Every dart pays." },
  { name: "trailer-card-hazards", text: "Every pub fights back." },
  { name: "trailer-card-run", text: "Four venues. Four bosses. One run." },
];

function card(name: string, ms: number): TrailerShot {
  return { name, scenario: "store-art", seed: name, fromMs: 0, ms };
}

export const TRAILER: readonly TrailerShot[] = [
  { name: "maximum", scenario: "crowd-back-room", fromMs: 250, ms: 3300 },
  card("trailer-card-goal", 1300),
  // The result card would come over the next frame, here and in "last-leg".
  { name: "checkout", scenario: "moment-punch-in", fromMs: 4700, ms: 3100 },
  card("trailer-card-gold", 1200),
  { name: "streak", scenario: "leg-hot-streak", fromMs: 7700, ms: 1700 },
  { name: "shop", scenario: "run-shop-full", fromMs: 0, ms: 1800 },
  card("trailer-card-hazards", 1300),
  { name: "swell", scenario: "hazard-heavy-swell", fromMs: 400, ms: 1900 },
  { name: "smoke", scenario: "hazard-smoke-bank", fromMs: 2900, ms: 1700 },
  { name: "ice", scenario: "hazard-iced-rings", fromMs: 500, ms: 1700 },
  { name: "clock", scenario: "twist-closing-time", fromMs: 5200, ms: 1600 },
  { name: "spotlight", scenario: "hazard-spotlight", fromMs: 500, ms: 2000 },
  card("trailer-card-run", 1700),
  { name: "opponents", scenario: "run-choice", fromMs: 0, ms: 1600 },
  { name: "harbour", scenario: "crowd-harbour-bar", fromMs: 1300, ms: 2000 },
  { name: "boss", scenario: "boss-league-final", fromMs: 0, ms: 1800 },
  { name: "boss-leg", scenario: "rule-any-other-business", fromMs: 0, ms: 1800 },
  { name: "last-leg", scenario: "moment-run-won", fromMs: 700, ms: 2300 },
  { name: "trailer-end", scenario: "store-art", seed: "trailer-end", fromMs: 0, ms: 3600 },
];

/** How long the trailer is, in milliseconds. */
export const TRAILER_MS = TRAILER.reduce((sum, shot) => sum + shot.ms, 0);
