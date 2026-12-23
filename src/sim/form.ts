import { findCheckout } from "../core/ai/checkout";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import type { EffectPipeline } from "../core/effects/pipeline";
import { createRng } from "../core/rng";
import { type BotKind, createBot } from "./bots";
import { practise, type ThrowRecord } from "./throw-log";

/**
 * A bot's form: how well and how fast it throws on a plain board, alone. These are the numbers a
 * darts player knows about themselves, so they are what the bots are set by (`docs/simulator.md`).
 */
export interface Form {
  readonly darts: number;
  /** Points a visit of three darts, over whole legs of 501. */
  readonly average: number;
  /** Darts at a bed that would have finished the leg, and the share of them that did. */
  readonly finishes: number;
  readonly checkoutRate: number;
  /** Seconds of aiming a dart: the mean, and the times one dart in ten is under and over. */
  readonly seconds: number;
  readonly quickest: number;
  readonly slowest: number;
  /** The share of darts lost to the visit timer. */
  readonly lost: number;
  /** Breath used a visit, in milliseconds. */
  readonly breathMs: number;
}

const BOARD = createBoardGeometry();

export function measureForm(
  bot: BotKind,
  skill: number,
  darts: number,
  seed: string,
  {
    hurry,
    ...more
  }: {
    readonly visitTimeMs?: number;
    readonly effects?: EffectPipeline;
    readonly hurry?: number;
  } = {},
): Form & { readonly throws: readonly ThrowRecord[] } {
  const { throws, legDarts } = practise(createBot(bot, skill, createRng(`${seed}/bot`), hurry), {
    seed,
    darts,
    startScore: 501,
    board: NO_MODIFIERS,
    ...more,
  });
  const thrown = throws.filter((t) => !t.lost);
  const times = thrown.map((t) => t.aimMs / 1000).sort((a, b) => a - b);
  const at = (q: number): number => times[Math.floor(q * (times.length - 1))] ?? 0;
  const finishing = throws.filter((t) => findCheckout(t.left, 1, BOARD) !== null);
  const all = legDarts.reduce((n, d) => n + d, 0);
  // Every dart of a visit from the lost one on counts as thrown at nothing.
  const lost = throws.filter((t) => t.lost).reduce((n, t) => n + 3 - t.dart, 0);
  const visits = new Set(throws.map((t) => `${t.leg}:${t.visit}`)).size;
  return {
    darts: throws.length,
    average: all === 0 ? 0 : (legDarts.length * 501 * 3) / all,
    finishes: finishing.length,
    checkoutRate: finishing.length === 0 ? 0 : legDarts.length / finishing.length,
    seconds: times.reduce((s, t) => s + t, 0) / Math.max(1, times.length),
    quickest: at(0.1),
    slowest: at(0.9),
    lost: lost / Math.max(1, thrown.length + lost),
    breathMs: throws.reduce((s, t) => s + t.breathMs, 0) / Math.max(1, visits),
    throws,
  };
}

export function formatForms(
  bot: BotKind,
  darts: number,
  forms: readonly { readonly skill: number; readonly form: Form }[],
  held: readonly string[] = [],
): string {
  const head = [
    "Skill",
    "Average",
    "Checkout %",
    "Seconds a dart",
    "10-90%",
    "Lost %",
    "Breath ms",
  ];
  const rows = forms.map(({ skill, form: f }) => [
    String(skill),
    f.average.toFixed(1),
    (f.checkoutRate * 100).toFixed(1),
    f.seconds.toFixed(2),
    `${f.quickest.toFixed(1)}-${f.slowest.toFixed(1)}`,
    (f.lost * 100).toFixed(2),
    f.breathMs.toFixed(0),
  ]);
  return [
    `The ${bot} bot alone from 501, ${darts} darts at each skill, ${held.length === 0 ? "with nothing in force" : `with ${held.join(", ")}`}.`,
    "",
    ...[head, ...rows].map((cells) =>
      cells
        .map((c) => c.padEnd(16))
        .join("")
        .trimEnd(),
    ),
  ].join("\n");
}
