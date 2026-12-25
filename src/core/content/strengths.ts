import type { Hit } from "../board/hit-test";
import { defineEffect, type EffectState, type LegSoFar } from "../effects/effect";
import type { OcheConditions } from "../play/conditions";
import { offForAVisit, type QuirkWords } from "./habits";
import { type FlagState, fieldsOf, QUIRK_PRIORITY } from "./quirk-parts";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * Plain strengths (`kind: "strength"`): when somebody throws well and when they don't. They make people
 * differ, and one line on the card tells it. Unlike a habit (`quirks.ts`) they ask for no answer.
 *
 * They all work through the rival's scatter (`OcheConditions.rivalScatter`), for whole visits.
 */

const WIDER = { min: 1, max: 3 } as const;
const NARROWER = { min: 0.3, max: 1 } as const;

const scattered = (c: OcheConditions, by: number): OcheConditions => ({
  ...c,
  rivalScatter: c.rivalScatter * by,
});

/** The rival's visits finished this leg. */
export type VisitsState = { readonly visits: number };

/** The state of somebody who changes as the leg goes on. */
function countsVisits(what: string) {
  const start: VisitsState = Object.freeze({ visits: 0 });
  return {
    initialState: start,
    assertState: (state: EffectState, leg: LegSoFar): void => {
      const { visits } = fieldsOf(state, ["visits"], what);
      const wanted = leg.rival.visits.length;
      if (visits !== wanted) throw new RangeError(`visits must be ${wanted}: ${String(visits)}`);
    },
    onVisitEnd: (
      visit: { readonly player: number },
      { state, owner }: { readonly state: VisitsState; readonly owner: number | null },
    ): VisitsState => (visit.player === owner ? state : { visits: state.visits + 1 }),
    onLegEnd: (): VisitsState => start,
  };
}

/** Slow starter: scatters `cold` times as wide for `visits` visits, then `warm` times, which is narrower. */
export const slowStarter = defineFactory({
  type: "slow-starter",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { visits: { min: 1, max: 10, integer: true }, cold: WIDER, warm: NARROWER },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<VisitsState>({
      id,
      priority,
      scope,
      ...countsVisits("a slow starter"),
      modifyConditions: (c, { state }) => scattered(c, state.visits < n.visits ? n.cold : n.warm),
    }),
});

/**
 * Warms up: scatters `cold` times as wide at first, and `perVisit` less after every visit of theirs, down
 * to `warm` times.
 */
export const warmsUp = defineFactory({
  type: "warms-up",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { cold: WIDER, perVisit: { min: 0, max: 0.5 }, warm: NARROWER },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<VisitsState>({
      id,
      priority,
      scope,
      ...countsVisits("one who warms up"),
      modifyConditions: (c, { state }) =>
        scattered(c, Math.max(n.warm, n.cold - state.visits * n.perVisit)),
    }),
});

const TIMES: Partial<Record<Hit["ring"], number>> = { single: 1, double: 2, treble: 3 };

/** What a dart scores on the bare board, whatever the player's upgrades make of it. */
function boardPoints({ ring, segment }: Hit): number {
  if (ring === "bull") return 50;
  if (ring === "outer-bull") return 25;
  return (TIMES[ring] ?? 0) * (segment ?? 0);
}

/**
 * Easily rattled: a visit of the player's with `points` or more on the bare board, and no bust, makes the
 * rival scatter `scatter` times as wide in their next.
 */
export const rattled = defineFactory({
  type: "rattled",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { points: { min: 1, max: 180, integer: true }, scatter: WIDER },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<FlagState>({
      id,
      priority,
      scope,
      ...offForAVisit(
        ({ darts }) =>
          darts.every((d) => d.outcome !== "bust") &&
          darts.reduce((sum, d) => sum + boardPoints(d.hit), 0) >= n.points,
        "one who is easily rattled",
      ),
      modifyConditions: (c, { state }) => (state.on ? scattered(c, n.scatter) : c),
    }),
});

/** Closer: scatters `scatter` times as wide, which is narrower, from the visit that starts with `from` or less. */
export const closer = defineFactory({
  type: "closer",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { from: { min: 2, max: 501, integer: true }, scatter: NARROWER },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<FlagState>({
      id,
      priority,
      scope,
      initialState: { on: false },
      modifyConditions: (c, { state }) => (state.on ? scattered(c, n.scatter) : c),
      assertState: (state, leg) => {
        const { on } = fieldsOf(state, ["on"], "a closer");
        const left = leg.rival.visits.at(-1)?.scoreAfter ?? Number.POSITIVE_INFINITY;
        if (on !== left <= n.from) throw new RangeError(`on doesn't fit ${left} left`);
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? state : { on: visit.scoreAfter <= n.from },
      onLegEnd: () => ({ on: false }),
    }),
});

/** What both have left after their last visits, or null before the first. */
export type LeadState = { readonly yours: number | null; readonly theirs: number | null };

const NOBODY_AHEAD: LeadState = Object.freeze({ yours: null, theirs: null });

/** How far the rival is ahead, below 0 for behind. 0 until both have thrown. */
const leadOf = ({ yours, theirs }: LeadState): number =>
  yours === null || theirs === null ? 0 : yours - theirs;

/**
 * Front runner: scatters `ahead` times as wide, which is narrower, while they have less left than the
 * player, and `behind` times as wide while they have more.
 */
export const frontRunner = defineFactory({
  type: "front-runner",
  priority: QUIRK_PRIORITY,
  scope: "player",
  numbers: { ahead: NARROWER, behind: WIDER },
  create: ({ id, priority, scope, numbers: n }) =>
    defineEffect<LeadState>({
      id,
      priority,
      scope,
      initialState: NOBODY_AHEAD,
      modifyConditions: (c, { state }) => {
        const lead = leadOf(state);
        return lead === 0 ? c : scattered(c, lead > 0 ? n.ahead : n.behind);
      },
      assertState: (state, leg) => {
        const found = fieldsOf(state, ["yours", "theirs"], "a front runner");
        const wanted = {
          yours: leg.visits.at(-1)?.scoreAfter ?? null,
          theirs: leg.rival.visits.at(-1)?.scoreAfter ?? null,
        };
        if (found.yours !== wanted.yours || found.theirs !== wanted.theirs) {
          throw new RangeError(`the scores must be ${wanted.yours} and ${wanted.theirs}`);
        }
      },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner
          ? { ...state, yours: visit.scoreAfter }
          : { ...state, theirs: visit.scoreAfter },
      onLegEnd: () => NOBODY_AHEAD,
    }),
});

export const STRENGTH_FACTORIES: readonly EffectFactory[] = Object.freeze([
  slowStarter,
  rattled,
  closer,
  frontRunner,
  warmsUp,
]);

export const STRENGTH_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "slow-starter",
    kind: "strength",
    name: "Slow Starter",
    description: "Throws wide for {visits} visits, then finds the range.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "slow-starter", numbers: { visits: 3, cold: 1.4, warm: 0.88 } },
  },
  {
    id: "rattled",
    kind: "strength",
    name: "Easily Rattled",
    description: "Goes wide for a visit after you hit {points} or more, upgrades aside.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "rattled", numbers: { points: 100, scatter: 1.4 } },
  },
  {
    id: "closer",
    kind: "strength",
    name: "Closer",
    description: "Throws better from {from} left, when a finish is on.",
    rarity: "common",
    tags: ["finish"],
    effect: { type: "closer", numbers: { from: 170, scatter: 0.85 } },
  },
  {
    id: "front-runner",
    kind: "strength",
    name: "Front Runner",
    description: "Throws better while ahead of you, and worse while behind.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "front-runner", numbers: { ahead: 0.87, behind: 1.13 } },
  },
  {
    id: "warms-up",
    kind: "strength",
    name: "Warms Up",
    description: "Starts cold, and throws a little better every visit.",
    rarity: "common",
    tags: ["nerves"],
    effect: { type: "warms-up", numbers: { cold: 1.3, perVisit: 0.08, warm: 0.8 } },
  },
]);

/** The words of each strength, by its factory's type. */
export const STRENGTH_WORDS: Readonly<Record<string, QuirkWords>> = Object.freeze({
  "slow-starter": {
    detail: () => "Get away early",
    status: (inForce, _, n) => [
      (inForce as VisitsState).visits < (n.visits ?? 0)
        ? "Still finding the range"
        : "Found the range",
    ],
  },
  rattled: {
    detail: () => "A big visit now and then does it",
    status: (_, now) => ((now as FlagState).on ? ["Rattled for a visit"] : []),
  },
  closer: {
    detail: () => "Get there first",
    status: (_, now) => ((now as FlagState).on ? ["Can smell the finish"] : []),
  },
  "front-runner": {
    detail: () => "Stay in front",
    status: (_, now) => {
      const lead = leadOf(now as LeadState);
      if (lead === 0) return [];
      return [lead > 0 ? "Ahead, and enjoying it" : "Behind, and minding it"];
    },
  },
  "warms-up": {
    detail: () => "Don't let it drag on",
    status: (inForce, _, n) => {
      const scatter = (n.cold ?? 1) - (inForce as VisitsState).visits * (n.perVisit ?? 0);
      if (scatter > 1) return ["Still cold"];
      return [scatter > (n.warm ?? 1) ? "Warming up" : "Warm as toast"];
    },
  },
});
