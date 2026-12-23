import type { Ladder } from "../core/content/ladder";
import type { ContentRegistry } from "../core/content/registry";
import { type ContentDef, maxLevel } from "../core/content/schema";
import { bonusId, TRAIT_DEFS } from "../core/content/traits";
import type { Effect } from "../core/effects/effect";
import type { DealtLeg } from "./dealt";
import { type Estimate, fitLine } from "./regression";

/**
 * What every upgrade, level, set, twist and hazard is worth in legs won, and which of them stand out.
 *
 * **The lift** of an item is how many more legs in 100 the bot wins with it than without it, the rest
 * of the leg being equal. It comes from the dealt legs (`dealt.ts`), with one linear fit per skill
 * over all of them: won or not, against the ladder leg and everything the leg held. So an item is
 * compared with an empty slot at the same leg of the ladder, not with whoever happened to get there
 * without it. Its standard error is the fit's, from how far the legs really scatter around it.
 *
 * - An upgrade's lift is its first level's. `<upgrade>:up` is what each further level adds, on average.
 * - A set's lift is what its bonus adds to the same cards without the bonus.
 * - A hazard's is what it costs over a whole leg, at the levels it builds up to on the way.
 *
 * **The rule for a flag.** An item is an outlier when it is more than `FAR_POINTS` legs in 100 and
 * more than `SURE` standard errors from the middle of its group. The groups are the upgrades of a
 * rarity, the levels, the smaller and the full sets, the twists, and the hazards, and the middle is
 * the median of those that touch the darts. An item is also flagged when it works the wrong way round
 * by the same two limits: an upgrade that loses legs, or a hazard that wins them.
 *
 * **The controls.** An upgrade or a twist that only pays gold can't change a dart, so its true lift is
 * 0. They are left out of the medians, and show whether the measuring is sound: their lifts should
 * scatter around 0 by about their standard errors. A large report shows a little more at high skill,
 * because the fit adds lifts up and cards that work together are worth more than that
 * (`docs/simulator.md`).
 *
 * **How many legs.** A flag needs `SURE` standard errors, so an item `FAR_POINTS` out can be told only
 * once its standard error is at most `FINE_POINTS`. The report says how many legs a skill that
 * takes for each kind of item. Until then an item without a flag is only "not known".
 */
export const FAR_POINTS = 4;
export const SURE = 4;
export const FINE_POINTS = FAR_POINTS / SURE;

export type OutlierKind = "upgrade" | "level" | "set" | "full-set" | "twist" | "hazard";
export type Flag = "high" | "low" | "wrong-way";

export interface OutlierReport {
  /** Dealt legs at each skill. */
  readonly legs: number;
  readonly rule: { readonly points: number; readonly standardErrors: number };
  readonly skills: readonly OutlierSkill[];
  /** The legs a skill that settle every item of a kind, at the skill that takes the most. */
  readonly legsNeeded: Readonly<Record<OutlierKind, number | null>>;
}

export interface OutlierSkill {
  readonly skill: number;
  readonly legs: number;
  readonly winRate: number | null;
  /** The controls' lifts in standard errors, as a root mean square: about 1 when all is well. */
  readonly controlSpread: number | null;
  readonly items: readonly OutlierRow[];
}

export interface OutlierRow {
  /** The content ID, or `<upgrade>:up` for its further levels. */
  readonly id: string;
  readonly name: string;
  readonly kind: OutlierKind;
  readonly group: string;
  /** It only pays gold, so its true lift is 0. */
  readonly control: boolean;
  /** Legs that had it. */
  readonly n: number;
  /** Legs in 100, or null when too few legs had it to tell. */
  readonly lift: number | null;
  readonly standardError: number | null;
  /** The middle of its group at this skill. */
  readonly middle: number | null;
  readonly flag: Flag | null;
}

interface Item extends Pick<OutlierRow, "id" | "name" | "kind" | "group" | "control"> {
  /** How many of it the leg had: 0 or 1, but up to 2 further levels. */
  readonly count: (leg: DealtLeg) => number;
}

/** Everything the report measures, in the content's order. */
function itemsOf(content: ContentRegistry): Item[] {
  const upgrades = content.ofKind("upgrade");
  const levelOf = (leg: DealtLeg, id: string): number =>
    leg.upgrades.includes(id) ? (leg.levels[id] ?? 1) : 0;
  return [
    ...upgrades.map(
      (d): Item => ({
        id: d.id,
        name: d.name,
        kind: "upgrade",
        group: d.rarity,
        control: onlyPays(d, content),
        count: (leg) => Math.min(1, levelOf(leg, d.id)),
      }),
    ),
    ...upgrades
      .filter((d) => maxLevel(d) > 1)
      .map(
        (d): Item => ({
          id: `${d.id}:up`,
          name: `${d.name}, a further level`,
          kind: "level",
          group: "level",
          control: onlyPays(d, content),
          count: (leg) => Math.max(0, levelOf(leg, d.id) - 1),
        }),
      ),
    ...TRAIT_DEFS.flatMap((trait) =>
      trait.bonuses.map((bonus, i): Item => {
        const id = bonusId(trait.id, bonus.count);
        return {
          id,
          name: `${trait.name}, ${bonus.count}`,
          kind: i === trait.bonuses.length - 1 ? "full-set" : "set",
          group: i === trait.bonuses.length - 1 ? "full set" : "small set",
          control: onlyPays(content.get(id), content),
          count: (leg) => Number(leg.bonuses && leg.sets.includes(id)),
        };
      }),
    ),
    ...(["twist", "hazard"] as const).flatMap((kind) =>
      content.ofKind(kind).map(
        (d): Item => ({
          id: d.id,
          name: d.name,
          kind,
          group: kind,
          control: onlyPays(d, content),
          count: (leg) =>
            Number(kind === "twist" ? leg.twist === d.id : leg.hazards.includes(d.id)),
        }),
      ),
    ),
  ];
}

/** Whether all the content's effect ever does is change what darts pay. */
function onlyPays(def: ContentDef, content: ContentRegistry): boolean {
  const changesPlay: readonly (keyof Effect)[] = [
    "modifyBoard",
    "modifyMatch",
    "modifyConditions",
    "modifySway",
    "modifyLanding",
    "scoreHit",
    "clearsHazards",
  ];
  const effect = content.createEffect(def.id);
  return effect.modifyReward !== undefined && changesPlay.every((h) => effect[h] === undefined);
}

export function outlierReport(
  skills: readonly number[],
  legs: number,
  legsOf: (skill: number) => readonly DealtLeg[],
  ladder: Ladder,
  content: ContentRegistry,
): OutlierReport {
  const items = itemsOf(content);
  const bySkill = skills.map((skill) => skillRows(skill, legsOf(skill), items, ladder));
  const needed = (kind: OutlierKind): number | null => {
    let most = 0;
    for (const s of bySkill) {
      for (const row of s.items.filter((r) => r.kind === kind)) {
        if (row.standardError === null) return null;
        most = Math.max(most, s.legs * (row.standardError / FINE_POINTS) ** 2);
      }
    }
    // Two figures are all it is good for: a standard error is an estimate too.
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, most))) - 1);
    return Math.ceil(most / unit) * unit;
  };
  return {
    legs,
    rule: { points: FAR_POINTS, standardErrors: SURE },
    skills: bySkill,
    legsNeeded: {
      upgrade: needed("upgrade"),
      level: needed("level"),
      set: needed("set"),
      "full-set": needed("full-set"),
      twist: needed("twist"),
      hazard: needed("hazard"),
    },
  };
}

function skillRows(
  skill: number,
  legs: readonly DealtLeg[],
  items: readonly Item[],
  ladder: Ladder,
): OutlierSkill {
  // The ladder leg, the trait a case was drawn from and the sets it reaches are only there to be
  // equal on both sides. Cards of one trait help each other, bonus or not.
  const setIds = items.filter((i) => i.kind === "set" || i.kind === "full-set").map((i) => i.id);
  const columns: ((leg: DealtLeg) => number)[] = [
    ...items.map((i) => i.count),
    ...ladder.legs.map((_, i) => (leg: DealtLeg) => Number(leg.leg === i)),
    ...TRAIT_DEFS.map((t) => (leg: DealtLeg) => Number(leg.theme === t.id)),
    ...setIds.map((id) => (leg: DealtLeg) => Number(leg.sets.includes(id))),
  ];
  const estimates = fitLine(
    legs.map((leg) => ({
      y: leg.won ? 100 : 0,
      on: columns.flatMap((count, i) => Array.from({ length: count(leg) }, () => i)),
    })),
    columns.length,
  );
  const measured = items.map((item, i) => ({
    item,
    estimate: estimates[i] ?? null,
    n: legs.filter((leg) => item.count(leg) > 0).length,
  }));
  const middles = new Map<string, number | null>();
  for (const { item } of measured) {
    const group = measured.flatMap((m) =>
      m.item.group === item.group && !m.item.control && m.estimate !== null
        ? [m.estimate.value]
        : [],
    );
    middles.set(item.group, median(group));
  }
  const controls = measured.flatMap((m) =>
    m.item.control && m.estimate !== null ? [m.estimate.value / m.estimate.standardError] : [],
  );
  return {
    skill,
    legs: legs.length,
    winRate: legs.length === 0 ? null : round(legs.filter((l) => l.won).length / legs.length, 4),
    controlSpread:
      controls.length === 0
        ? null
        : round(Math.sqrt(controls.reduce((s, z) => s + z * z, 0) / controls.length), 2),
    items: measured.map(({ item, estimate, n }): OutlierRow => {
      const middle = middles.get(item.group) ?? null;
      const { count: _, ...what } = item;
      return {
        ...what,
        n,
        lift: estimate === null ? null : round(estimate.value, 2),
        standardError: estimate === null ? null : round(estimate.standardError, 2),
        middle: middle === null ? null : round(middle, 2),
        flag: item.control || estimate === null ? null : flagOf(item.kind, estimate, middle),
      };
    }),
  };
}

function flagOf(kind: OutlierKind, { value, standardError }: Estimate, middle: number | null) {
  const stands = (off: number): boolean => off > FAR_POINTS && off > SURE * standardError;
  if (kind === "hazard" ? stands(value) : kind !== "twist" && stands(-value)) return "wrong-way";
  if (middle === null) return null;
  if (stands(value - middle)) return "high";
  return stands(middle - value) ? "low" : null;
}

function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length / 2;
  const at = (i: number): number => sorted[i] ?? 0;
  if (sorted.length === 0) return null;
  return sorted.length % 2 === 1 ? at(Math.floor(mid)) : (at(mid - 1) + at(mid)) / 2;
}

function round(value: number, digits: number): number {
  return Math.round(value * 10 ** digits) / 10 ** digits;
}

const KINDS: readonly (readonly [OutlierKind, string])[] = [
  ["upgrade", "Upgrades, at level 1"],
  ["level", "Further levels, each over the one below"],
  ["set", "Small sets, over the same cards without the bonus"],
  ["full-set", "Full sets, over the same cards without the last bonus"],
  ["twist", "Twists"],
  ["hazard", "Hazards"],
];

const FLAG_WORDS: Readonly<Record<Flag, string>> = {
  high: "HIGH",
  low: "LOW",
  "wrong-way": "WRONG WAY",
};

/** The report's part of the summary, as lines. `table` draws a table as the rest of it does. */
export function formatOutliers(
  report: OutlierReport,
  table: (head: readonly string[], rows: readonly (readonly string[])[]) => string,
): string[] {
  const { rule, skills } = report;
  const out = [
    "",
    `== Outliers: what each thing is worth in legs won, from ${report.legs} dealt legs at each skill`,
    "",
    "Lift: legs in 100 won with it over the same leg without it, ± one standard error. The legs are dealt at random against an even rival, so nothing has to survive to be counted.",
    `Flagged: more than ${rule.points} legs in 100 and more than ${rule.standardErrors} standard errors from the middle of its group (HIGH, LOW), or that far the wrong way round (WRONG WAY).`,
    `"gold" only pays gold: its true lift is 0, so it shows the noise. "?" marks a standard error above ${FINE_POINTS}, where an outlier could still hide.`,
    `Legs won: ${skills.map((s) => `skill ${s.skill} ${s.winRate === null ? "-" : `${(s.winRate * 100).toFixed(1)}%`}`).join(", ")}. The gold items' lifts, in standard errors (about 1 is sound): ${skills.map((s) => s.controlSpread?.toFixed(2) ?? "-").join(", ")}.`,
  ];
  for (const [kind, title] of KINDS) {
    const rows = skills[0]?.items.filter((i) => i.kind === kind) ?? [];
    out.push("", `${title}:`);
    out.push(
      table(
        ["Item", "Group", ...skills.map((s) => `Skill ${s.skill}`)],
        rows.map((row) => [
          row.id,
          row.control ? `${row.group}, gold` : row.group,
          ...skills.map((s) => cell(s.items.find((i) => i.id === row.id && i.kind === kind))),
        ]),
      ),
    );
  }
  out.push("");
  const flagged = skills.flatMap((s) => s.items.filter((i) => i.flag !== null));
  const names = [...new Set(flagged.map((i) => i.id))];
  out.push(names.length === 0 ? "No outliers." : `Outliers (${names.length}):`);
  for (const id of names) {
    const where = skills.flatMap((s) => {
      const row = s.items.find((i) => i.id === id && i.flag !== null);
      return row?.flag == null
        ? []
        : [
            `skill ${s.skill} ${FLAG_WORDS[row.flag]} (${signed(row.lift)}, middle ${signed(row.middle)})`,
          ];
    });
    out.push(`- ${flagged.find((i) => i.id === id)?.name ?? id}: ${where.join(", ")}`);
  }
  out.push("");
  const needs = KINDS.map(
    ([kind]) => `${kind.replace("-", " ")}s ${report.legsNeeded[kind] ?? "more than this"}`,
  );
  out.push(
    `Legs a skill for a standard error of ${FINE_POINTS} on every one of them, so that nothing ${rule.points} out can hide: ${needs.join(", ")}. This report had ${report.legs}.`,
  );
  return out;
}

function cell(row: OutlierRow | undefined): string {
  if (row?.lift == null || row.standardError === null) return "-";
  const flag = row.flag === null ? "" : ` ${FLAG_WORDS[row.flag]}`;
  const unsure = row.standardError > FINE_POINTS ? "?" : "";
  return `${signed(row.lift)} ±${row.standardError.toFixed(1)}${unsure}${flag}`;
}

function signed(value: number | null): string {
  return value === null ? "-" : `${value >= 0 ? "+" : ""}${value.toFixed(1)}`;
}
