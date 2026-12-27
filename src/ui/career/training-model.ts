import {
  ATTRIBUTE_TEXTS,
  ATTRIBUTES,
  type Attribute,
  overallOf,
} from "../../core/career/player/attributes";
import { DRILLS, type DrillKind } from "../../core/career/types";
import {
  activityText,
  DRILL_NAMES,
  type FreshnessView,
  freshnessOf,
  gainsText,
  type WeekRow,
} from "./office-model";
import type { CareerSource } from "./source";

/** Training: the six attributes with what they do, the drills, and what every week is filled with. */
export interface TrainingView {
  readonly overall: number;
  readonly attributes: readonly AttributeRow[];
  readonly drills: readonly DrillRow[];
  /** The standing plan's five slots. */
  readonly standing: readonly Pick<WeekRow, "slot" | "what" | "detail">[];
  readonly freshness: FreshnessView;
}

export interface AttributeRow {
  readonly id: Attribute;
  readonly name: string;
  readonly text: string;
  readonly value: number;
  /** What the last week brought, `+1.4`, or null for nothing to speak of. */
  readonly gained: string | null;
}

export interface DrillRow {
  readonly id: DrillKind;
  readonly name: string;
  readonly text: string;
  /** What a slot of it would bring this week. */
  readonly brings: string;
  readonly best: string;
}

const DRILL_TEXTS: Readonly<Record<DrillKind, string>> = {
  clock: "1 to 20 in order, with as few darts as you can.",
  "hundred-at-twenty": "A hundred darts at treble 20. Count what goes in.",
  "doubles-ladder": "Three darts at every double. A miss costs points.",
  "one-two-one": "Finish 121 with nine darts, then one more.",
  pressure: "One dart at a double, with everybody watching.",
  "long-breath": "Stay on the bull until the breath runs out.",
  "practice-match": "Legs against whoever came along.",
};

export function trainingOf(source: CareerSource): TrainingView {
  const { career, api } = source;
  return {
    overall: Math.round(overallOf(career.attributes)),
    attributes: ATTRIBUTES.map((id) => {
      const gained = career.lastWeek?.gains[id] ?? 0;
      return {
        id,
        name: ATTRIBUTE_TEXTS[id].name,
        text: ATTRIBUTE_TEXTS[id].effect,
        value: Math.round(career.attributes[id]),
        gained: gained < 0.05 ? null : `+${gained.toFixed(1)}`,
      };
    }),
    drills: DRILLS.map((id) => ({
      id,
      name: DRILL_NAMES[id],
      text: DRILL_TEXTS[id],
      brings: gainsText(api.previewSlot(career, { do: "train", drill: id }).gains) || "–",
      best: String(career.bests.drills.find(({ drill }) => drill === id)?.score ?? "–"),
    })),
    standing: career.plan.standing.map((activity, slot) => ({
      slot,
      // Without the job, its days are for rest until something else is put there (`weekSlots`).
      ...activityText(activity.do === "work" && !career.belongings.job ? { do: "rest" } : activity),
    })),
    freshness: freshnessOf(career.freshness),
  };
}
