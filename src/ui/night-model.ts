import { TIERS, tierLines, tierOf } from "../core/content/tiers";
import { NO_HINTS_SCORE, type RunTerms, scoreFactor, termsOf } from "../core/run/terms";
import { count } from "./count";

/**
 * The difficulty tier and the hints as the player reads them: the night of the week a run is
 * played on. As plain data: the choice before a new run, the line beside the leg, a leg lost with a
 * spare left, and what they make of the run score. `night-panel.ts` and `hud.ts` only draw it.
 */

/** The choice of the night and the hints, on the screen before a new run. */
export interface HudNight {
  readonly tiers: readonly HudTier[];
  /** The picked tier's line, in the league's voice. */
  readonly about: string;
  /** What it does, in short lines. */
  readonly lines: readonly string[];
  readonly hints: { readonly on: boolean; readonly label: string; readonly note: string };
  /** What the picks multiply the run score by, together: `Run score ×1.25`. */
  readonly factor: string;
}

export interface HudTier {
  readonly id: string;
  readonly name: string;
  readonly picked: boolean;
}

export function nightOf(tier: string, hints: boolean): HudNight {
  const picked = tierOf(tier);
  // The factor has a place of its own, with the hints in it.
  const lines = tierLines(picked).slice(0, -1);
  return {
    tiers: TIERS.map(({ id, name }) => ({ id, name, picked: id === tier })),
    about: picked.about,
    lines,
    hints: {
      on: hints,
      label: "Checkout and points hints",
      note: `Off: ${factorOf(NO_HINTS_SCORE)}`,
    },
    factor: `Run score ${factorOf(scoreFactor(termsOf(tier, hints)))}`,
  };
}

/** A factor as it reads: `×1.5`, `×1.875`. */
export function factorOf(factor: number): string {
  return `×${Number(factor.toFixed(3))}`;
}

/** What the night of the leg in play comes with, in as few words as the plate has room for. */
export function nightRules({ terms, spares }: Terms): string {
  const hints = terms.hints ? "" : "no hints";
  if (terms.spares === 0) return hints === "" ? "" : "No hints";
  const left = `${spares} spare leg${spares === 1 ? "" : "s"}`;
  return hints === "" ? left : `${left}  ·  ${hints}`;
}

/** The night in the run's summary, with the spare legs left: `Tuesday Night · 2 spare legs · no hints`. */
export function nightLine({ terms, spares }: Terms): string {
  return [
    tierOf(terms.tier).name,
    ...(terms.spares === 0 ? [] : [spareLegs(spares)]),
    ...(terms.hints ? [] : ["no hints"]),
  ].join("  ·  ");
}

/** What a run says of its night. */
interface Terms {
  readonly terms: RunTerms;
  /** The spare legs left. */
  readonly spares: number;
}

function spareLegs(n: number): string {
  if (n === 0) return "no spare legs left";
  return `${n} spare leg${n === 1 ? "" : "s"}`;
}

/** What a lost leg with a spare costs: said on its result card, once the spare is used. */
export function spareNote(left: number): string {
  const after = left === 0 ? "That was your last." : `You have ${left} left.`;
  return `A spare leg covers it: you play this leg again. ${after}`;
}

/**
 * The score in the summary: the points, as the HUD counts them up in the legs, with each factor on them, and
 * the run score they come to. The two names are for these two numbers everywhere.
 */
export function scoreRows(run: {
  readonly score: number;
  readonly total: number;
  readonly terms: RunTerms;
}): { readonly label: string; readonly value: string }[] {
  const { terms } = run;
  const factors = [
    ...(terms.tierScore === 1
      ? []
      : [`${tierOf(terms.tier).name.split(" ")[0]} ${factorOf(terms.tierScore)}`]),
    ...(terms.hintsScore === 1 ? [] : [`no hints ${factorOf(terms.hintsScore)}`]),
  ];
  return [
    { label: "Points", value: [count(run.score), ...factors].join(", ") },
    { label: "Run score", value: count(run.total) },
  ];
}
