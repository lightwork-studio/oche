import { scaleRing, setSegmentValue } from "../board/geometry";
import { defineEffect, PRIORITY } from "../effects/effect";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * Test fixtures: a few sample effect factories and a tiny content set that uses them. They prove
 * that each kind of hook works and how effects stack and conflict. They are not game content, and
 * only tests import them. The real upgrades, hazards and twists come with their own tasks.
 */

/** Board: scales the treble ring's width (a "scale"). */
export const trebleWidth = defineFactory({
  type: "treble-width",
  priority: PRIORITY.scale,
  scope: "everyone",
  numbers: { factor: { min: 0, max: 4 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyBoard: (m) => scaleRing(m, "treble", numbers.factor),
  }),
});

/** Board: sets one segment's value (a "set"). */
export const segmentValue = defineFactory({
  type: "segment-value",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { segment: { min: 1, max: 20, integer: true }, value: { min: -100, max: 100 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyBoard: (m) => setSegmentValue(m, numbers.segment, numbers.value),
  }),
});

/** Sway: scales the sway's amplitude. */
export const steadyHand = defineFactory({
  type: "steady-hand",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { sway: { min: 0, max: 2 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifySway: (p) => ({
      ...p,
      sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * numbers.sway },
    }),
  }),
});

/** Sway: adds to the breath budget of each visit. */
export const deepBreath = defineFactory({
  type: "deep-breath",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { ms: { min: 0, max: 10_000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifySway: (p) => ({
      ...p,
      breathe: { ...p.breathe, budgetMs: p.breathe.budgetMs + numbers.ms },
    }),
  }),
});

/** Landing: pulls the dart a share of the way towards the board's centre. */
export const pullToCentre = defineFactory({
  type: "pull-to-centre",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { share: { min: 0, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyLanding: (p) => ({ x: p.x * (1 - numbers.share), y: p.y * (1 - numbers.share) }),
  }),
});

/** Landing: moves the dart by a random offset from the run's `Rng`, up to `mm` on each axis. */
export const jitter = defineFactory({
  type: "jitter",
  priority: PRIORITY.add,
  scope: "everyone",
  numbers: { mm: { min: 0, max: 50 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyLanding: (p, { rng }) => ({
      x: p.x + (rng.next() * 2 - 1) * numbers.mm,
      y: p.y + (rng.next() * 2 - 1) * numbers.mm,
    }),
  }),
});

/** Scoring: multiplies the score of a treble (a "scale"). */
export const trebleMultiplier = defineFactory({
  type: "treble-multiplier",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0, max: 10 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    scoreHit: (s) =>
      s.hit.ring === "treble"
        ? { ...s, hit: { ...s.hit, score: s.hit.score * numbers.factor } }
        : s,
  }),
});

/** Scoring: sets the score of every treble (a "set"). */
export const trebleScore = defineFactory({
  type: "treble-score",
  priority: PRIORITY.set,
  scope: "player",
  numbers: { score: { min: -1000, max: 1000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    scoreHit: (s) =>
      s.hit.ring === "treble" ? { ...s, hit: { ...s.hit, score: numbers.score } } : s,
  }),
});

/** Rules: a treble may finish a leg, as a double does. */
export const treblesFinish = defineFactory({
  type: "trebles-finish",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: {},
  create: ({ id, priority, scope }) => ({
    id,
    priority,
    scope,
    initialState: null,
    scoreHit: (s) => (s.hit.ring === "treble" ? { ...s, canFinish: true } : s),
  }),
});

/** Reward: multiplies the gold of every reward (a "scale", as a "happy hour" would). */
export const goldMultiplier = defineFactory({
  type: "gold-multiplier",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0, max: 10 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyReward: (r) => ({ ...r, gold: r.gold * numbers.factor }),
  }),
});

/** Reward: a dart in one segment pays `gold` more (an "add", as a "bounty" would). */
export const segmentBounty = defineFactory({
  type: "segment-bounty",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { segment: { min: 1, max: 20, integer: true }, gold: { min: 0, max: 1000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyReward: (r, { dart }) =>
      r.kind === "dart" && dart.hit.segment === numbers.segment
        ? { ...r, gold: r.gold + numbers.gold }
        : r,
  }),
});

/** Reward: pays `perLevel` gold more per level of the hot streak on each dart (reads the meters). */
export const streakTip = defineFactory({
  type: "streak-tip",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { perLevel: { min: 0, max: 100 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    initialState: null,
    modifyReward: (r, { economy }) =>
      r.kind === "dart" ? { ...r, gold: r.gold + numbers.perLevel * economy.streak } : r,
  }),
});

type Charges = { readonly left: number };

/**
 * Rules: forgives `perLeg` busts in each leg. While it has a charge, it offers to forgive any
 * dart that no effect before it has offered to forgive, and it spends a charge only when the
 * match forgave a bust on its own offer (`ctx.applied`). This is the pattern for every "once per
 * leg" bend: offer in `scoreHit` without taking over another effect's offer, and spend on
 * `applied`.
 */
export const forgiveBust = defineFactory({
  type: "forgive-bust",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: { perLeg: { min: 1, max: 9, integer: true } },
  create: ({ id, priority, scope, numbers }) => {
    const full: Charges = { left: numbers.perLeg };
    return defineEffect<Charges>({
      id,
      priority,
      scope,
      initialState: full,
      scoreHit: (s, { state }) =>
        state.left > 0 && !s.forgiveBust ? { ...s, forgiveBust: true } : s,
      onDartLanded: (_dart, { state, applied }) =>
        applied.forgiveBust ? { left: state.left - 1 } : state,
      onLegEnd: () => full,
    });
  },
});

/**
 * Rules: one more dart at the end of a visit, `perLeg` times in each leg. It adds its dart to any
 * others offered on the visit's last dart, and spends a charge only when the match added the
 * darts (`ctx.applied`). Two copies on the same dart add two darts and spend one charge each.
 */
export const spareDart = defineFactory({
  type: "spare-dart",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: { perLeg: { min: 1, max: 9, integer: true } },
  create: ({ id, priority, scope, numbers }) => {
    const full: Charges = { left: numbers.perLeg };
    return defineEffect<Charges>({
      id,
      priority,
      scope,
      initialState: full,
      scoreHit: (s, { state, dart }) =>
        state.left > 0 && dart.index === dart.dartsAllowed - 1
          ? { ...s, extraDarts: s.extraDarts + 1 }
          : s,
      onDartLanded: (_dart, { state, applied }) =>
        applied.extraDarts > 0 ? { left: state.left - 1 } : state,
      onLegEnd: () => full,
    });
  },
});

type Tally = {
  readonly darts: number;
  readonly ownDarts: number;
  readonly visits: number;
  readonly legs: number;
  readonly runs: number;
  readonly ended: boolean;
};

/** Events: counts what it sees, to show which events fire and when. */
export const tally = defineFactory({
  type: "tally",
  priority: PRIORITY.add,
  scope: "player",
  numbers: {},
  create: ({ id, priority, scope }) => {
    const start: Tally = { darts: 0, ownDarts: 0, visits: 0, legs: 0, runs: 0, ended: false };
    return defineEffect<Tally>({
      id,
      priority,
      scope,
      initialState: start,
      onDartLanded: (_dart, { state, dart }) => ({
        ...state,
        darts: state.darts + 1,
        ownDarts: state.ownDarts + (dart.own ? 1 : 0),
      }),
      onVisitEnd: (_visit, { state }) => ({ ...state, visits: state.visits + 1 }),
      onLegEnd: (_result, { state }) => ({ ...state, legs: state.legs + 1 }),
      onRunStart: ({ state }) => ({ ...state, runs: state.runs + 1 }),
      onRunEnd: ({ state }) => ({ ...state, ended: true }),
    });
  },
});

export const FIXTURE_FACTORIES: readonly EffectFactory[] = Object.freeze([
  trebleWidth,
  segmentValue,
  steadyHand,
  deepBreath,
  pullToCentre,
  jitter,
  trebleMultiplier,
  trebleScore,
  treblesFinish,
  forgiveBust,
  spareDart,
  tally,
  goldMultiplier,
  segmentBounty,
  streakTip,
]);

/** A tiny content set over the fixture factories, one of each kind at least. */
export const FIXTURE_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "test-wide-treble",
    kind: "upgrade",
    name: "Test wide treble",
    description: "The treble ring is half as wide again.",
    rarity: "common",
    tags: ["board"],
    effect: { type: "treble-width", numbers: { factor: 1.5 } },
  },
  {
    id: "test-treble-bonus",
    kind: "upgrade",
    name: "Test treble bonus",
    description: "Trebles score half as much again, rounded.",
    rarity: "rare",
    tags: ["scoring"],
    effect: { type: "treble-multiplier", numbers: { factor: 1.5 } },
  },
  {
    id: "test-second-chance",
    kind: "upgrade",
    name: "Test second chance",
    description: "One bust per leg doesn't count.",
    rarity: "uncommon",
    tags: ["rules"],
    effect: { type: "forgive-bust", numbers: { perLeg: 1 } },
  },
  {
    id: "test-fog",
    kind: "hazard",
    name: "Test fog",
    description: "Every dart lands up to 4 mm off.",
    rarity: "common",
    tags: ["landing"],
    effect: { type: "jitter", numbers: { mm: 4 } },
  },
  {
    id: "test-cheap-twenty",
    kind: "twist",
    name: "Test cheap twenty",
    description: "The 20 is worth 5.",
    rarity: "common",
    tags: ["board"],
    effect: { type: "segment-value", numbers: { segment: 20, value: 5 } },
  },
]);
