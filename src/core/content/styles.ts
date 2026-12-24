import { ID_PATTERN } from "./schema";
import { FULL_SET } from "./traits";

/**
 * The starting styles: the set of darts the player begins a run with. All of it is data; what the
 * numbers do is in `run/style.ts`, and when each opens is in `meta/unlocks.ts`.
 *
 * A style is a `Gear`: how many darts a visit has, how many upgrades fit in the case, how far the
 * hand sways, how wide the player's own rings are and how much of a hazard they feel. The first style
 * is the plain one (`PLAIN_GEAR`), open from the start, and bends nothing. Each of the others is
 * stronger at one thing and pays for it with another: at skill 4 the human bot wins about as many runs
 * with each (`docs/simulator.md`, "The styles").
 *
 * **Changing them.** A run keeps the gear it started with (`RunState.gear`), so the numbers here can
 * change under a saved run, and it plays on with its own. IDs are stable: a run and a profile keep
 * them, so taking a style out needs a new save version with a migration.
 */
export interface Gear {
  /** The player's darts in a visit. The opponent always has three. */
  readonly darts: number;
  /** Upgrades the player can hold at once, staples included. */
  readonly slots: number;
  /** How wide the hand sways, times the usual. */
  readonly sway: number;
  /** How wide each ring is on the player's own board, times the usual. */
  readonly treble: number;
  readonly double: number;
  readonly outerBull: number;
  readonly bull: number;
  /** The share of a hazard's level the player feels: 1 is all of it. */
  readonly hazards: number;
}

/**
 * What each number of a `Gear` may be. It covers the ranges of the effects made from it
 * (`run/style.ts`), and leaves room for the numbers to grow with what the player earns for good.
 */
export const GEAR_LIMITS: Readonly<
  Record<keyof Gear, { readonly min: number; readonly max: number; readonly whole?: boolean }>
> = Object.freeze({
  darts: { min: 1, max: 6, whole: true },
  slots: { min: 1, max: 64, whole: true },
  sway: { min: 0.1, max: 2 },
  treble: { min: 0.5, max: 3 },
  double: { min: 0.5, max: 3 },
  outerBull: { min: 0.5, max: 3 },
  bull: { min: 0.5, max: 3 },
  hazards: { min: 0, max: 1 },
});

/** The gear that bends nothing. */
export const PLAIN_GEAR: Gear = Object.freeze({
  darts: 3,
  slots: 4,
  sway: 1,
  treble: 1,
  double: 1,
  outerBull: 1,
  bull: 1,
  hazards: 1,
});

export interface StyleDef {
  readonly id: string;
  readonly name: string;
  /** A line about it, in the league's voice. What it does in numbers is `gearLines`. */
  readonly about: string;
  readonly gear: Gear;
}

/** The style every player has from the start. */
export const FIRST_STYLE = "house-darts";

const style = (id: string, name: string, about: string, gear: Partial<Gear> = {}): StyleDef =>
  Object.freeze({ id, name, about, gear: Object.freeze({ ...PLAIN_GEAR, ...gear }) });

/** Every style, in the order they are offered. */
export const STYLES: readonly StyleDef[] = Object.freeze([
  style(
    FIRST_STYLE,
    "House Darts",
    "From the jar behind the bar. They have been in every wall here, and they still fly.",
  ),
  style(
    "old-pair",
    "The Old Pair",
    "Heavy, true, and one short: the third went behind the radiator years ago.",
    { darts: 2, treble: 2.1, double: 2.2, outerBull: 1.5, bull: 1.5, sway: 0.65 },
  ),
  style(
    "handful",
    "The Handful",
    "Four thin darts and one clock. Somebody at the back is counting on their fingers.",
    { darts: 4, treble: 0.8, double: 0.85, outerBull: 0.8, bull: 0.8, sway: 1.2 },
  ),
  style(
    "all-weathers",
    "The All-Weathers",
    "They have seen storms, spilt pints and a power cut. The tin they come in is a small one.",
    { slots: 3, hazards: 0.1, treble: 1.15, double: 1.15, outerBull: 1.15, bull: 1.15 },
  ),
]);

/** Whether the game has the style `id`. */
export function hasStyle(id: string): boolean {
  return STYLES.some((s) => s.id === id);
}

/** The style `id`. Throws a `RangeError` for one there isn't. */
export function styleOf(id: string): StyleDef {
  const found = STYLES.find((s) => s.id === id);
  if (found === undefined) throw new RangeError(`no style ${id}`);
  return found;
}

/** Something a style does, as the player reads it: for them, against them, or neither. */
export interface GearLine {
  readonly text: string;
  readonly tone: "good" | "bad" | "plain";
}

/** What `gear` does, in short lines: what helps first, then what it costs. */
export function gearLines(gear: Gear): GearLine[] {
  const lines: GearLine[] = [];
  const add = (now: number, usual: number, text: string, moreIsGood = true): void => {
    const tone = now === usual ? "plain" : now > usual === moreIsGood ? "good" : "bad";
    lines.push({ text, tone });
  };
  add(gear.darts, PLAIN_GEAR.darts, `${gear.darts} darts a visit`);
  add(gear.slots, PLAIN_GEAR.slots, `Room for ${gear.slots} upgrades`);
  if (gear.slots < FULL_SET) lines.push({ text: `No full sets of ${FULL_SET}`, tone: "bad" });
  const rings = [
    ["Every ring", ["treble", "double", "outerBull", "bull"]],
    ["Trebles", ["treble"]],
    ["Doubles", ["double"]],
    ["Bulls", ["outerBull", "bull"]],
  ] as const;
  const told = new Set<keyof Gear>();
  for (const [name, fields] of rings) {
    const [first] = fields;
    const width = gear[first];
    if (told.has(first) || fields.some((f) => gear[f] !== width)) continue;
    for (const f of fields) told.add(f);
    if (width !== 1) add(width, 1, `${name} ${percent(width)} ${width > 1 ? "wider" : "narrower"}`);
  }
  if (gear.sway !== 1) {
    const more = gear.sway > 1;
    add(gear.sway, 1, `Aim sways ${percent(gear.sway)} ${more ? "more" : "less"}`, false);
  }
  if (gear.hazards !== 1) {
    const text =
      gear.hazards === 0
        ? "Hazards don't touch you"
        : `Hazards hit you ${percent(gear.hazards)} softer`;
    add(gear.hazards, 1, text, false);
  }
  const order = { good: 0, plain: 1, bad: 2 };
  return lines.sort((a, b) => order[a.tone] - order[b.tone]);
}

/** How far `scale` is from 1. */
function percent(scale: number): string {
  return `${Math.round(Math.abs(scale - 1) * 100)}%`;
}

/** What is wrong with `gear`, or null: a number out of `GEAR_LIMITS`. */
export function gearProblem(gear: Gear): string | null {
  for (const [field, { min, max, whole }] of Object.entries(GEAR_LIMITS)) {
    const value = gear[field as keyof Gear];
    if (
      !Number.isFinite(value) ||
      value < min ||
      value > max ||
      (whole && !Number.isInteger(value))
    ) {
      return `${field} must be ${whole ? "a whole number " : ""}from ${min} to ${max}: ${value}`;
    }
  }
  return null;
}

for (const { id, gear } of STYLES) {
  const problem = ID_PATTERN.test(id) ? gearProblem(gear) : "its ID isn't one";
  if (problem !== null) throw new RangeError(`the style ${id}: ${problem}`);
}
