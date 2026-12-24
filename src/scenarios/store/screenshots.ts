/**
 * The screenshots of the store page, in the order they go up in. Each is a scenario as it stands, HUD and all,
 * drawn at 1920×1080: Steam wants to see the game and nothing else on them. `pnpm store:shots` writes them.
 */
export interface StoreScreenshot {
  /** The file's name, without its place in the order. */
  readonly name: string;
  readonly scenario: string;
  /** The moment, in milliseconds of frozen time. The scenario's own shot when left out. */
  readonly atMs?: number;
  /** The `data-testid` of a button to press at that moment. */
  readonly press?: string;
  /** What it is there to show, for docs/store/README.md. */
  readonly shows: string;
}

export const STORE_SCREENSHOTS: readonly StoreScreenshot[] = [
  {
    name: "final-180",
    scenario: "crowd-league-final",
    atMs: 2650,
    shows: "A 180 at the League Final",
  },
  { name: "throw", scenario: "hand-flight", shows: "The throw, in the Back Room" },
  { name: "shop", scenario: "run-shop-full", shows: "The shop between legs" },
  {
    name: "one-dart-to-win",
    scenario: "moment-punch-in",
    atMs: 5400,
    shows: "One dart from winning, at the Ski Lodge",
  },
  {
    name: "boss",
    scenario: "rule-closed-for-inspection",
    atMs: 900,
    shows: "A boss at the Harbour Bar, whose house rule shuts a quarter of the board",
  },
  {
    name: "hazard",
    scenario: "hazard-smoke-bank",
    atMs: 4300,
    shows: "A hazard: smoke over half the board",
  },
  { name: "opponents", scenario: "run-choice", shows: "The choice between two opponents" },
  {
    name: "twist",
    scenario: "twist-closing-time",
    shows: "A rule twist: Closing Time, with nine seconds a visit",
  },
  { name: "nights", scenario: "style-choice", shows: "The nights and the starting styles" },
  {
    name: "record-book",
    scenario: "record-book",
    press: "book-tab-achievements",
    shows: "The record book, at the achievements",
  },
];
