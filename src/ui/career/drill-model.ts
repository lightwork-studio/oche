import {
  type Asked,
  countBreaths,
  DRILL_LENGTH,
  FIRST_FINISH,
} from "../../core/career/drills/count";
import { askedAnew, countOf, type Drill, wentIn } from "../../core/career/drills/drill";
import { goalFor, type Thrower } from "../../core/career/drills/goals";
import type { Partner } from "../../core/career/drills/partners";
import { matchStats } from "../../core/career/match/match";
import type { DrillKind, Gains } from "../../core/career/types";
import { BEST_FACTOR, DRILL_TEXTS, practiceText } from "../../core/career/week/training";
import type { DrillNow, DrillOver } from "../../render/drill-game";
import type { HudModel } from "../hud-model";
import { average, fullName, plural } from "./format";
import { gainsText } from "./office-model";
import type { CareerSource } from "./source";

/** The training drills as the screens say them: at the board, on the page before one, and in the lists. */

/** A drill's own count in words: `38 darts`, `142 points`, `2 finishes`. */
export function scoreText(kind: DrillKind, score: number): string {
  switch (kind) {
    case "clock":
      return plural(score, "dart");
    case "one-two-one":
      return finishesText(score - FIRST_FINISH);
    case "practice-match":
      return `${average(score)} average`;
    default:
      return plural(score, "point");
  }
}

function finishesText(finishes: number): string {
  return finishes === 0 ? "No finish" : finishes === 1 ? "1 finish" : `${finishes} finishes`;
}

/** What the next dart is for: `Double 7`. */
export function askedText({ ring, segment }: Asked): string {
  if (ring === "bull") return "Hold the bull";
  if (ring === "any") return `Number ${segment}`;
  return `${ring === "treble" ? "Treble" : "Double"} ${segment}`;
}

// --- At the board -----------------------------------------------------------------------------------

/** What stands beside the board in a drill, as plain data. `drill-hud.ts` only draws it. */
export interface DrillModel {
  readonly name: string;
  /** `Dart 12 of 60`. */
  readonly progress: string;
  /** The score and the best, at 121 after what is left, and in a practice match after what both have left. */
  readonly rows: readonly DrillRow[];
  readonly visit: readonly { readonly text: string; readonly good: boolean }[] | null;
  /** What to throw at now, or null where nothing is asked. */
  readonly asked: string | null;
  readonly checkout: readonly string[] | null;
  readonly seconds: number | null;
  /** What a screen reader says once as there is something new to throw at, and null in between. */
  readonly says: string | null;
  readonly card: DrillCard | null;
  /** The heart at the edge of the picture: how dark it gets now, from 0 to 1. */
  readonly pulse: number;
  readonly canSkip: boolean;
  /** Whether the dart goes by itself, so that the player only aims and holds their breath. */
  readonly goesAlone: boolean;
}

export interface DrillRow {
  readonly id: "score" | "best" | "left" | "you" | "them";
  readonly label: string;
  readonly value: string;
  readonly big: boolean;
}

export interface DrillCard {
  readonly title: string;
  readonly score: string;
  /** How the score came about, where that isn't plain, or null. */
  readonly how: string | null;
  readonly best: string;
  /** `Steadiness +0.13`, and how that compares. */
  readonly trained: string;
  readonly text: string;
  /** That the gains can still change, or null where they can't. */
  readonly open: string | null;
}

/** What a drill brings is worked out as the week begins, with the days as they are then. */
const STILL_OPEN = "Counts for good when the week begins. A more tiring day before it brings less.";

export function drillModel(now: DrillNow, model: HudModel): DrillModel {
  const { drill, best, over } = now;
  const { kind, match } = drill;
  const count = countOf(drill);
  const good = wentIn(drill);
  const asked = count.asked === null ? goText(drill) : askedText(count.asked);
  const bestText = best === null ? "None yet" : scoreText(kind, best);
  const score = scoreShown(kind, count.score);
  return {
    name: DRILL_TEXTS[kind].name,
    progress: progressText(drill),
    rows:
      kind === "practice-match"
        ? practiceRows(drill, bestText)
        : [
            // At 121 what is left says what to throw at, so that is the number to see.
            ...(kind === "one-two-one"
              ? [{ id: "left", label: "Left", value: String(leftOf(drill)), big: true } as const]
              : []),
            { id: "score", label: scoreLabel(kind), value: score, big: kind !== "one-two-one" },
            { id: "best", label: "Best", value: bestText, big: false },
          ],
    // A breath has one dart.
    visit: (kind === "long-breath" ? model.visit.slots.slice(0, 1) : model.visit.slots).map(
      (text, i) => ({ text, good: good[i] === true }),
    ),
    asked,
    checkout: kind === "one-two-one" || kind === "practice-match" ? model.checkout : null,
    seconds: model.timer?.urgent === true ? model.timer.seconds : null,
    says: match.play.turn === 0 && askedAnew(drill) ? saysNow(drill, asked, score) : null,
    card: over === null ? null : cardOf(kind, over, best),
    pulse: now.heart.strength * (0.35 + 0.65 * now.heart.beat),
    canSkip: now.canSkip && over === null,
    goesAlone: kind === "long-breath",
  };
}

/** The next go at 121, as nothing else is asked of the player. */
function goText(drill: Drill): string | null {
  return drill.kind === "one-two-one" ? `Finish ${countOf(drill).score}` : null;
}

/** What the player has left, after every dart. */
const leftOf = ({ match }: Drill): number => match.play.match.legs.at(-1)?.scores[0] ?? 0;

function saysNow(drill: Drill, asked: string | null, score: string): string {
  const left = leftOf(drill);
  if (drill.kind === "practice-match") return `You have ${left} left.`;
  if (drill.kind === "one-two-one") return `${asked}. You have ${left} left.`;
  if (drill.kind === "clock") return `${asked}. ${progressText(drill)}.`;
  if (drill.kind === "long-breath") {
    // The score goes up all through a breath. Only what the finished ones brought is said, before the next.
    const { score: so } = countBreaths(drill.notes, drill.notes.length);
    return `${asked}. ${progressText(drill)}. Score ${so}.`;
  }
  return `${asked ?? ""}. ${scoreLabel(drill.kind)} ${score}.`;
}

const scoreLabel = (kind: DrillKind): string =>
  kind === "clock" ? "Darts" : kind === "one-two-one" ? "Finishes" : "Score";
const scoreShown = (kind: DrillKind, score: number): string =>
  kind === "practice-match"
    ? average(score)
    : String(kind === "one-two-one" ? score - FIRST_FINISH : score);

function progressText(drill: Drill): string {
  const { kind, match, notes } = drill;
  const { score, done, of } = countOf(drill);
  const { clockDarts } = DRILL_LENGTH;
  switch (kind) {
    case "clock":
      return `Dart ${Math.min(clockDarts, score + 1)} of ${clockDarts}`;
    case "one-two-one": {
      const visits = match.play.match.legs.at(-1)?.visits.length ?? 0;
      const thrown = match.play.phase === "visit-over" ? visits : visits + 1;
      const go = Math.min(of, notes.length + 1);
      return `Go ${go} of ${of}, visit ${Math.min(DRILL_LENGTH.visitsPerGo, thrown)}`;
    }
    case "long-breath":
      return `Breath ${Math.min(of, notes.length + 1)} of ${of}`;
    case "practice-match":
      return `One leg from ${DRILL_LENGTH.startScore}`;
    default:
      return `Dart ${Math.min(of, done + 1)} of ${of}`;
  }
}

function practiceRows({ match }: Drill, best: string): readonly DrillRow[] {
  const [you, them] = match.play.match.legs.at(-1)?.scores ?? [0, 0];
  const [mine] = matchStats(match);
  return [
    { id: "you", label: "You", value: String(you), big: true },
    { id: "them", label: match.setup.opponent?.name ?? "", value: String(them), big: true },
    {
      id: "score",
      label: "Average",
      value: mine.darts === 0 ? "–" : average(mine.average),
      big: false,
    },
    { id: "best", label: "Best", value: best, big: false },
  ];
}

function cardOf(kind: DrillKind, over: DrillOver, best: number | null): DrillCard {
  const { score, newBest, gains, factor } = over;
  const missing = kind === "clock" ? score - DRILL_LENGTH.clockDarts : 0;
  return {
    title: best === null ? "That's a start" : newBest ? "Your best yet" : "That's that",
    score: scoreText(kind, score),
    how:
      missing > 0
        ? `${DRILL_LENGTH.clockDarts} thrown, ${plural(missing, "number")} missing`
        : null,
    best:
      best === null
        ? "Your first time at it"
        : `Best ${newBest ? "before" : "so far"}: ${scoreText(kind, best)}`,
    trained: trainedText(gains) || "Nothing you could tell",
    text: moreText(factor),
    open: over.canBringLess ? STILL_OPEN : null,
  };
}

/** How `factor` compares with training by itself, no finer than anybody could feel. */
function moreText(factor: number): string {
  const more = 5 * Math.round(20 * (factor - 1));
  if (factor <= 1) return "As much as it brings by itself";
  return more < 5 ? "Hardly more than by itself" : `About ${more}% more than by itself`;
}

// --- Before it --------------------------------------------------------------------------------------

/** The page before a drill, and the one it goes on from. */
export interface DrillPreview {
  readonly slot: number;
  readonly kind: DrillKind;
  readonly name: string;
  readonly text: string;
  /** Whether it has begun and waits at the board. */
  readonly begun: boolean;
  readonly figures: readonly { readonly label: string; readonly value: string }[];
  readonly partners: readonly { readonly id: string; readonly name: string }[];
  /** That the figures can still change, or null where they can't. */
  readonly open: string | null;
}

export function drillPreviewOf(
  source: CareerSource,
  slot: number | undefined,
): DrillPreview | null {
  const { career, api } = source;
  const { drill } = career;
  const at = drill?.slot ?? slot;
  const row = api.weekSlots(career).find((s) => s.kind === "activity" && s.slot === at);
  if (row?.kind !== "activity" || row.done !== null || row.activity.do !== "train") return null;
  if (drill === null && career.week.stage !== "plan") return null;
  const { drill: kind } = row.activity;
  const { gains } = api.previewSlot(career, row.activity, row.slot);
  const setup = drill?.board.setup ?? {
    attributes: api.playingAttributes(career),
    shape: api.shape(career, row.slot),
  };
  const best = career.bests.drills.find((b) => b.drill === kind);
  const partner = drill?.board.setup.opponent ?? null;
  return {
    slot: row.slot,
    kind,
    name: DRILL_TEXTS[kind].name,
    text: partner === null ? DRILL_TEXTS[kind].text : practiceText(partner.name),
    begun: drill !== null,
    figures: [
      { label: "Your best", value: best === undefined ? "None yet" : scoreText(kind, best.score) },
      { label: "By itself it brings", value: trainedText(gains) || "–" },
      { label: "Played well, up to", value: trainedText(scaled(gains, BEST_FACTOR)) || "–" },
      { label: "For that you need", value: goalText(kind, setup) },
    ],
    partners:
      kind === "practice-match" && drill === null
        ? api.drillPartners(career).map((p) => ({ id: String(p.person.id), name: partnerText(p) }))
        : [],
    open: api.canBringLess(career, row.slot) ? STILL_OPEN : null,
  };
}

const PARTNERS: Readonly<Record<Partner["kind"], string>> = {
  weaker: "you should beat them",
  even: "as good as you",
  stronger: "better than you",
};

function partnerText({ kind, person }: Partner): string {
  return `${fullName(person)}, ${average(person.average)}: ${PARTNERS[kind]}`;
}

/** What the most takes: `40 darts or fewer`. */
function goalText(kind: DrillKind, thrower: Thrower): string {
  const { full } = goalFor(kind, thrower);
  if (kind === "clock") {
    const darts = Math.floor(full);
    // There are 20 numbers, so nobody needs fewer.
    return darts <= 20 ? "20 darts" : `${darts} darts or fewer`;
  }
  if (kind === "practice-match") return `${average(full)} average`;
  if (kind === "one-two-one") return finishesText(Math.ceil(full) - FIRST_FINISH);
  return plural(Math.ceil(full), "point");
}

/** What a drill trained: `Steadiness +0.13`, and a practice match only as the sum of its six. */
function trainedText(gains: Gains): string {
  const all = Object.values(gains);
  if (all.length < 4) return gainsText(gains, 2);
  const sum = all.reduce((a, b) => a + b, 0);
  return sum < 0.005 ? "" : `A bit of everything, +${sum.toFixed(2)} in all`;
}

function scaled(gains: Gains, by: number): Gains {
  return Object.fromEntries(Object.entries(gains).map(([a, gain]) => [a, gain * by]));
}
