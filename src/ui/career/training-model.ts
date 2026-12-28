import {
  ATTRIBUTE_TEXTS,
  ATTRIBUTES,
  type Attribute,
  overallOf,
} from "../../core/career/player/attributes";
import { type Career, DRILLS, type DrillKind } from "../../core/career/types";
import { DRILL_TEXTS } from "../../core/career/week/training";
import { scoreText } from "./drill-model";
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
      text: DRILL_TEXTS[id].text,
      brings: gainsText(api.previewSlot(career, { do: "train", drill: id }).gains) || "–",
      best: bestOf(career, id),
    })),
    standing: career.plan.standing.map((activity, slot) => ({
      slot,
      // Without the job, its days are for rest until something else is put there (`weekSlots`).
      ...activityText(activity.do === "work" && !career.belongings.job ? { do: "rest" } : activity),
    })),
    freshness: freshnessOf(career.freshness),
  };
}

function bestOf({ bests }: Career, id: DrillKind): string {
  const best = bests.drills.find(({ drill }) => drill === id);
  return best === undefined ? "–" : scoreText(id, best.score);
}
