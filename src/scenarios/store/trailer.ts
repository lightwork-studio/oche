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

/** A shot of a moment of a run at the oche (`moments.ts`). */
function run(name: string, moment: string, fromMs: number, ms: number): TrailerShot {
  return { name, scenario: "store-run", seed: moment, fromMs, ms };
}

export const TRAILER: readonly TrailerShot[] = [
  run("maximum", "maximum-back-room", 750, 3300),
  card("trailer-card-goal", 1300),
  // The result card comes soon after, here and in "last-leg".
  run("checkout", "checkout-ski-lodge", 1200, 2900),
  card("trailer-card-gold", 1200),
  run("streak", "streak", 1150, 2200),
  { name: "shop", scenario: "run-shop-full", fromMs: 0, ms: 1800 },
  card("trailer-card-hazards", 1300),
  run("swell", "heavy-swell", 900, 1900),
  run("smoke", "smoke-bank", 2900, 1800),
  run("ice", "iced-rings", 700, 1700),
  { name: "clock", scenario: "twist-closing-time", fromMs: 7700, ms: 2000 },
  run("spotlight", "spotlight", 300, 2000),
  card("trailer-card-run", 1700),
  { name: "opponents", scenario: "run-choice", fromMs: 0, ms: 1600 },
  run("harbour", "maximum-harbour-bar", 1900, 1900),
  { name: "boss", scenario: "boss-league-final", fromMs: 0, ms: 1800 },
  { name: "boss-leg", scenario: "rule-any-other-business", fromMs: 0, ms: 1800 },
  run("last-leg", "last-leg", 500, 2500),
  { name: "trailer-end", scenario: "store-art", seed: "trailer-end", fromMs: 0, ms: 3600 },
];

/** How long the trailer is, in milliseconds. */
export const TRAILER_MS = TRAILER.reduce((sum, shot) => sum + shot.ms, 0);
