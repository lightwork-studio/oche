import {
  ATTRIBUTE_TEXTS,
  ATTRIBUTES,
  type Attribute,
  overallOf,
} from "../../core/career/player/attributes";
import { plural } from "./format";
import { DRILL_NAMES, DRILL_TRAINS, type FreshnessView, freshnessOf } from "./office-model";
import { type CareerSource, DRILLS, type Drill, type SlotUse } from "./source";

/** Training: the six attributes with what they do, and the drills with what they are good for. */
export interface TrainingView {
  readonly overall: number;
  readonly attributes: readonly AttributeRow[];
  readonly drills: readonly DrillRow[];
  readonly freshness: FreshnessView;
  /** The first slot of the week that can be changed, or null. */
  readonly free: number | null;
  /** What the week has room for. */
  readonly note: string;
}

export interface AttributeRow {
  readonly id: Attribute;
  readonly name: string;
  readonly text: string;
  readonly value: number;
  /** `+1.4`, or null for nothing lately. */
  readonly gained: string | null;
}

export interface DrillRow {
  readonly id: Drill;
  readonly name: string;
  readonly text: string;
  readonly trains: string;
  readonly best: string;
  /** How often it is in this week's plan. */
  readonly planned: string;
}

const DRILL_TEXTS: Readonly<Record<Drill, string>> = {
  clock: "1 to 20 in order, with as few darts as you can.",
  hundred: "A hundred darts at treble 20. Count what goes in.",
  ladder: "Three darts at every double. A miss costs points.",
  "one-two-one": "Finish 121 with nine darts, then one more.",
  pressure: "One dart at a double, with everybody watching.",
  "long-breath": "Stay on the bull until the breath runs out.",
  practice: "Legs against somebody who came along.",
};

export function trainingOf(source: CareerSource): TrainingView | null {
  const { you } = source;
  if (you === null) return null;
  const free = you.slots.findIndex((s) => !s.done && s.use.kind !== "event");
  const open = you.slots.filter((s) => !s.done && s.use.kind !== "event").length;
  return {
    overall: Math.round(overallOf(you.attributes)),
    attributes: ATTRIBUTES.map((id) => {
      const gained = you.gained[id] ?? 0;
      return {
        id,
        name: ATTRIBUTE_TEXTS[id].name,
        text: ATTRIBUTE_TEXTS[id].effect,
        value: Math.round(you.attributes[id]),
        gained: gained < 0.05 ? null : `+${gained.toFixed(1)}`,
      };
    }),
    drills: DRILLS.map((id) => {
      const times = you.slots.filter((s) => s.use.kind === "train" && s.use.drill === id).length;
      return {
        id,
        name: DRILL_NAMES[id],
        text: DRILL_TEXTS[id],
        trains: DRILL_TRAINS[id],
        best: you.bests[id] ?? "–",
        planned: times === 0 ? "" : times === 1 ? "This week" : `${times} times this week`,
      };
    }),
    freshness: freshnessOf(you.freshness),
    free: free < 0 ? null : free,
    note:
      open === 0
        ? "This week is full. There is always the next one."
        : `${plural(open, "slot")} of ${you.slots.length} still yours to plan this week.`,
  };
}

/** One thing a slot can be used for, for the list the office opens. */
export interface UseRow {
  readonly id: string;
  readonly use: SlotUse;
  readonly name: string;
  readonly text: string;
}

export function usesOf(): readonly UseRow[] {
  return [
    ...DRILLS.map((drill) => ({
      id: drill,
      use: { kind: "train", drill } as const,
      name: DRILL_NAMES[drill],
      text: DRILL_TRAINS[drill],
    })),
    { id: "work", use: { kind: "work" }, name: "A day at work", text: "About £110" },
    { id: "rest", use: { kind: "rest" }, name: "Feet up", text: "Freshness" },
  ];
}
