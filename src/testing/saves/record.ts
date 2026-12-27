import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { currentLeg, currentPlayer, type Dart } from "../../core/match/match";
import { createRng, type Rng } from "../../core/rng";
import type { NewRun } from "../../core/run/run";
import { decodeRunSave, encodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../../core/run/session";
import { createHand, HANDS } from "./hand";

export { SAVE_VERSION };

/**
 * Makes a set of old saves: plays runs with the game's own code and keeps a few of the files it
 * writes on the way, at every stage of a run and with as much of the content as they come across.
 * `pnpm saves:add` runs it (`write.ts`), with today's code or with that of an older commit, so it uses
 * nothing that the oldest set's version didn't have, and looks at the files only as plain data.
 */

/** A save as the game wrote it. The name says where it is from. */
export interface OldSave {
  readonly name: string;
  readonly text: string;
}

export interface SaveSet {
  readonly version: number;
  readonly saves: readonly OldSave[];
  /** How each save's leg ended with the code that wrote the set, by the save's name (`endOf`). */
  readonly ends: Readonly<Record<string, string>>;
  /** The content that no leg of the set is played with, and the `MOMENTS` that no save is from. */
  readonly missing: readonly string[];
}

/**
 * The upgrades that were open to a new player in version 10, the first to lock any. A list of its own,
 * so that a set doesn't change when the unlocks do.
 */
const OPEN_AT_FIRST: readonly string[] = [
  ...["fresh-flights", "bar-towel", "fat-wire", "wide-lane", "dinner-plate", "bullseye-lens"],
  ...["chalk-line", "plumb-bob", "friendly-neighbour", "old-faithful", "lodestone-tips"],
  ...[
    "chalked-fingers",
    "firm-grip",
    "first-of-the-night",
    "closing-in",
    "deep-lungs",
    "slow-pulse",
  ],
  ...["ice-in-the-veins", "fast-start", "day-shift", "spare-flight", "pint-money", "bull-market"],
  ...["tab-runner", "silver-service", "tip-jar"],
];

/** A new player's first run. */
const FIRST_RUN: NewRun = {
  id: "0d8f3c5be2a94716b7c01e9d5a42f683",
  number: 1,
  unlocked: OPEN_AT_FIRST,
};
/** A later one, with some more open. */
const LATER_RUN: NewRun = {
  id: "9a41e6f07bd2483c8e15c3a7f90b6d24",
  number: 23,
  unlocked: [...OPEN_AT_FIRST, "prize-cheque", "gold-watch", "second-wind"],
};
/** One that started while the profile couldn't be read, so with a stand-in for its number. */
const STAND_IN: NewRun = {
  id: "57c2b8e94f1d4a06a3e87d10c6f5924b",
  number: 7,
  provisional: true,
  unlocked: OPEN_AT_FIRST,
};

/** The nights, as version 13, the first with any, names them, with the hints on and off. */
const TUESDAY: NewRun = { tier: "tuesday" };
const THURSDAY: NewRun = { tier: "thursday" };
const SATURDAY: NewRun = { tier: "saturday" };
const NO_HINTS: NewRun = { hints: false };

/**
 * What the runs start with, in turn, as `startRunSession` takes it. The first of every four has
 * everything open. The starting styles are named as version 12, the first with any, names them. The
 * very first run has no night, as the runs that began before there were any.
 *
 * Every third run gives up when it loses (`recordSet`), the ninth of these too, so its style has another.
 *
 * When a new version gives a run another choice at its start, add a start for each value of it, four at
 * a time or in the ones there are: older versions leave out what they don't know, so for them it stays
 * the same four in turn, and the same code goes on making the same set.
 */
export const STARTS: readonly NewRun[] = [
  {},
  { ...FIRST_RUN, ...TUESDAY },
  { ...LATER_RUN, ...THURSDAY, ...NO_HINTS },
  { ...STAND_IN, ...SATURDAY },
  { style: "handful", ...TUESDAY, ...NO_HINTS },
  { ...FIRST_RUN, ...THURSDAY },
  { ...LATER_RUN, style: "old-pair", ...SATURDAY, ...NO_HINTS },
  { ...STAND_IN, ...THURSDAY },
  { style: "handful", ...TUESDAY },
  { ...FIRST_RUN, ...TUESDAY, ...NO_HINTS },
  { ...LATER_RUN, style: "all-weathers", ...THURSDAY },
  { ...STAND_IN, ...SATURDAY },
];

const LADDER = PLACEHOLDER_LADDER;
const STEP_MS = 1000 / 60;
/**
 * Runs to choose the saves from, at least. There are more until one is won, and that after a leg played again
 * from version 13 on, the first with spare legs, up to `MOST_RUNS`.
 */
const RUNS = 14;
const MOST_RUNS = 140;
/** The run the set has to have, which more runs are played for. */
const WON = SAVE_VERSION >= 13 ? "won after a spare leg" : "won";
/** How often a lost leg is tried again from its start, to see the rest of the ladder. */
const TRIES = 40;
/** Runs after those that go for the content the others didn't come across, at most. */
const MORE_RUNS = 90;
/** Runs after those for the `MOMENTS`, at most. */
const MOMENT_RUNS = 30;
/** Steps between two saves within a visit, on average. */
const STEPS_PER_SAVE = 400;

/** How long the game holds the player's clicks off as a leg starts. */
const GUARD_MS = 500;
/** The twist that lets a leg be finished on any bed, and so go on with 1 left. The first is version 9's. */
const ANY_FINISH = "any-way-home";
/** Moments in a leg that are too short or too rare to be in a set by luck, as `momentsIn` says them. */
const MOMENTS: readonly string[] = [
  ...["the clicks held off, player's turn", "the clicks held off, rival's turn"],
  "a dart on show that the clock threw",
  ...["the player on 1, player's turn", "the player on 1, rival's turn"],
  // Only Tuesday Night has a second spare leg, and version 13 was the first with any.
  ...(SAVE_VERSION >= 13 ? ["a leg lost twice", "a leg at its third go"] : []),
];

/** Plays the runs and chooses the saves. The same code always makes the same set. */
export function recordSet(): SaveSet {
  const all: OldSave[] = [];
  let won = false;
  let runs = 0;
  for (; runs < RUNS || (!won && runs < MOST_RUNS); runs++) {
    const end = climb(`v${SAVE_VERSION}-${runs + 1}`, STARTS[runs % STARTS.length], all, {
      givesUp: runs % 3 === 2,
      flick: runs % 2 === 1,
    });
    won ||= end === WON;
  }
  if (!won) throw new Error(`none of ${runs} runs was ${WON}, so there is no set`);
  const perEffect = new Map<string, Set<string>>();
  const saves = chooseSaves(all, (text) => thingsIn(text, perEffect));
  // What is still missing comes from runs that go for it, with everything open to them.
  const missing = everything();
  const found = (text: string): void => {
    for (const thing of contentIn(text)) missing.delete(thing);
  };
  for (const save of saves) found(save.text);
  const wanted = new Set(missing);
  const more: OldSave[] = [];
  for (let i = 0; i < MORE_RUNS && missing.size > 0; i++, runs++) {
    climb(`v${SAVE_VERSION}-${runs + 1}`, {}, more, { givesUp: false, missing, found });
  }
  saves.push(...chooseSaves(more, (text) => contentIn(text).filter((t) => wanted.has(t))));
  // The moments come from runs of their own, so that they add to a set and change nothing else in it.
  const moments = new Set(MOMENTS);
  const only = (session: RunSession): boolean =>
    momentsIn(session).filter((moment) => moments.delete(moment)).length > 0;
  for (let i = 0; i < MOMENT_RUNS && moments.size > 0; i++, runs++) {
    climb(`v${SAVE_VERSION}-${runs + 1}`, STARTS[i % STARTS.length], saves, {
      givesUp: false,
      only,
    });
  }
  return { version: SAVE_VERSION, saves, ends: endsOf(saves), missing: [...missing, ...moments] };
}

/** All the content the ladder can play a leg with, and each level an upgrade can have, as `contentIn` says it. */
function everything(): Set<string> {
  const kinds: readonly string[] = ["upgrade", "hazard", "twist", "habit", "strength", "rule"];
  const things = new Set<string>();
  const dealt = LADDER.venues.flatMap((venue) => venue.hazards?.pool ?? []);
  // An older version has fewer kinds, and none of the ones it doesn't know.
  for (const kind of kinds as readonly Parameters<typeof GAME_CONTENT.ofKind>[0][]) {
    for (const def of GAME_CONTENT.ofKind(kind)) {
      if (def.kind === "hazard" && !dealt.includes(def.id)) continue;
      things.add(def.id);
      for (const i of (def.levels ?? []).keys()) things.add(`level ${i + 2}`);
    }
  }
  return things;
}

/** The content the save's leg in play is played with, and the levels of its upgrades. */
function contentIn(text: string): string[] {
  const data: unknown = at(JSON.parse(text), "data");
  const effects = at(data, "leg", "play", "effects");
  if (!isData(effects)) return [];
  const levels = at(data, "run", "levels");
  return [
    ...Object.keys(effects).filter((id) => !id.includes("#")),
    ...Object.values(isData(levels) ? levels : {}).map((level) => `level ${level}`),
  ];
}

/** Which of the `MOMENTS` the run is in. */
function momentsIn({ between, state, run }: RunSession): string[] {
  const losses = run.results.filter(({ won, leg }) => !won && leg === run.leg).length;
  const twice = run.status === "playing" && losses === 2;
  if (between) return twice ? ["a leg lost twice"] : [];
  const turn = currentPlayer(state.match) === 0 ? "player's turn" : "rival's turn";
  return [
    ...(twice ? ["a leg at its third go"] : []),
    ...(state.guardMs > 0 ? [`the clicks held off, ${turn}`] : []),
    ...(state.darts.some((dart) => dart.timedOut) ? ["a dart on show that the clock threw"] : []),
    ...(currentLeg(state.match).scores[0] === 1 ? [`the player on 1, ${turn}`] : []),
  ];
}

export function endsOf(saves: readonly OldSave[]): Record<string, string> {
  return Object.fromEntries(saves.map((save) => [save.name, endOf(save)]));
}

const load = (text: string): RunSession =>
  resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });

interface Climb {
  /** The run ends where it is lost. Others go back to the leg's start and try again. */
  readonly givesUp: boolean;
  /** The run is thrown with the Flick controls. */
  readonly flick?: boolean;
  /** The content to go for, in the shop and on the cards. */
  readonly missing?: ReadonlySet<string>;
  /** Is told every save. */
  readonly found?: (text: string) => void;
  /**
   * Keeps only the saves this says yes to, asked after every step. Such a run is played for the
   * `MOMENTS`: its legs start with the clicks held off, and it goes for legs with any finish.
   */
  readonly only?: (session: RunSession) => boolean;
}

/**
 * Plays one run as far up the ladder as it goes, puts a save of every stage into `out`, and says how
 * the run ended.
 */
function climb(seed: string, start: NewRun | undefined, out: OldSave[], how: Climb): string {
  const rng = createRng(`${seed}/record`);
  let session = startRunSession(seed, { ladder: LADDER }, start);
  const keep = (stage: string): void => {
    if (how.only?.(session) === false) return;
    const name = `${seed} leg ${session.run.leg + 1} ${stage}`;
    const text = encodeRunSave(session.save());
    out.push({ name, text });
    how.found?.(text);
  };
  keep("start");
  let legStart = encodeRunSave(session.save());
  /** How often the leg was lost and played again on a spare leg, which there are from version 13 on. */
  let spared = 0;
  for (let tries = 0; ; ) {
    const luck = HANDS[rng.int(0, HANDS.length - 1)] ?? "plain";
    const { choice } = session.run;
    const anyFinish = choice !== null && choice[choice.picked ?? "safer"].twist.id === ANY_FINISH;
    const style = how.only !== undefined && anyFinish ? "one-left" : luck;
    const again = spared === 0 ? "" : `again ${spared} `;
    const hand = createHand(`${seed}/${session.run.leg}/${again}${tries}`, style, how.flick);
    for (let i = 1; !session.between; i++) {
      const { checkpoint } = session.step(hand.input(session), STEP_MS);
      if (checkpoint) hand.next();
      const chance = checkpoint ? 0.15 : 1 / STEPS_PER_SAVE;
      if (session.between) break;
      if (how.only !== undefined || rng.next() < chance) keep(`${again}try ${tries + 1} step ${i}`);
    }
    if (session.run.status === "playing" && session.run.results.at(-1)?.won === false) {
      // A spare leg covers the loss. A save from here on has the leg's next go, and no way back.
      spared++;
      tries = 0;
      keep(`lost ${spared}`);
      session.nextLeg(how.only === undefined ? 0 : GUARD_MS);
      keep(`again ${spared} start`);
      legStart = encodeRunSave(session.save());
      continue;
    }
    if (session.run.status === "lost") {
      if (tries === 0) keep("lost");
      if (how.givesUp || ++tries > TRIES) return "lost";
      session = load(legStart);
      continue;
    }
    if (session.run.status === "won") {
      keep("won");
      return session.run.results.some((leg) => !leg.won) ? "won after a spare leg" : "won";
    }
    tries = 0;
    spared = 0;
    keep("shop");
    if (shopAround(session, rng) || shopFor(session, how.missing)) keep("shop, bought");
    session.leaveShop();
    keep("after the shop");
    if (session.run.choice !== null) {
      const byLuck = rng.next() < 0.5 ? "riskier" : "safer";
      const wanted = how.only === undefined ? how.missing : new Set([ANY_FINISH]);
      session.choose(cardWith(session.run.choice, wanted) ?? byLuck);
      keep("picked");
    }
    session.nextLeg(how.only === undefined ? 0 : GUARD_MS);
    keep("start");
    legStart = encodeRunSave(session.save());
  }
}

/** Buys, raises, sells and rerolls at random. Says whether anything changed. */
function shopAround(session: RunSession, rng: Rng): boolean {
  let changed = false;
  for (let i = 0; i < 8; i++) {
    const luck = rng.next();
    const held = session.run.upgrades;
    const { ok } = session.shop(
      luck < 0.2 && held.length > 0
        ? { type: "raise", id: held[rng.int(0, held.length - 1)] ?? "" }
        : luck < 0.6
          ? { type: "buy", item: { offer: rng.int(0, 2) } }
          : luck < 0.7
            ? { type: "buy", item: { staple: luck < 0.65 ? "fresh-flights" : "bar-towel" } }
            : luck < 0.85 || held.length < 3
              ? { type: "reroll" }
              : { type: "sell", slot: rng.int(0, held.length - 1) },
    );
    changed ||= ok;
  }
  return changed;
}

/** Buys what is `missing`, in place of what the run has that isn't. */
function shopFor(session: RunSession, missing: ReadonlySet<string> = new Set()): boolean {
  let changed = false;
  for (let i = 0; i < 12; i++) {
    const { upgrades, shop } = session.run;
    const levels: Readonly<Record<string, number>> = session.run.levels ?? {};
    const raise = upgrades.find((id) => missing.has(`level ${(levels[id] ?? 1) + 1}`));
    if (raise !== undefined && session.shop({ type: "raise", id: raise }).ok) {
      changed = true;
      continue;
    }
    const offer = shop?.offers.findIndex((id) => id !== null && missing.has(id)) ?? -1;
    if (offer === -1) {
      if (missing.size === 0 || !session.shop({ type: "reroll" }).ok) return changed;
    } else if (!session.shop({ type: "buy", item: { offer } }).ok) {
      // No slot is free, or no gold is left. The one with the lowest level goes.
      const old = upgrades
        .map((id, slot) => ({ slot, level: levels[id] ?? 1, wanted: missing.has(id) }))
        .filter(({ wanted }) => !wanted)
        .sort((a, b) => a.level - b.level)[0];
      if (old === undefined) return changed;
      session.shop({ type: "sell", slot: old.slot });
    }
    changed = true;
  }
  return changed;
}

/** The card with something `missing` on it, or null. */
function cardWith(
  choice: NonNullable<RunSession["run"]["choice"]>,
  missing: ReadonlySet<string> = new Set(),
): "riskier" | "safer" | null {
  const has = ({ twist, quirk }: (typeof choice)["safer"]): boolean =>
    missing.has(twist.id) || missing.has(quirk ?? "");
  if (has(choice.riskier)) return "riskier";
  return has(choice.safer) ? "safer" : null;
}

/**
 * The saves that show the most between them: each next one is the one with the most that no save
 * chosen so far has, until nothing is missing. The stages of a run come before the content.
 */
function chooseSaves(all: readonly OldSave[], showing: (text: string) => string[]): OldSave[] {
  const left = all.map((save) => ({ save, has: showing(save.text) }));
  const seen = new Set<string>();
  const chosen: OldSave[] = [];
  for (;;) {
    let best = left[0];
    let most = 0;
    for (const entry of left) {
      const fresh = entry.has
        .filter((thing) => !seen.has(thing))
        .reduce((sum, thing) => sum + (thing.startsWith("stage") ? 100 : 1), 0);
      if (fresh > most) [best, most] = [entry, fresh];
    }
    if (best === undefined || most === 0) return chosen;
    chosen.push(best.save);
    for (const thing of best.has) seen.add(thing);
  }
}

type Data = Readonly<Record<string, unknown>>;
const isData = (value: unknown): value is Data => typeof value === "object" && value !== null;
const at = (value: unknown, ...path: string[]): unknown =>
  path.reduce((v, key) => (isData(v) ? v[key] : undefined), value);

/** What a save shows, as words: the stage, the content in play and the states of its effects. */
function thingsIn(text: string, perEffect: Map<string, Set<string>>): string[] {
  const data: unknown = at(JSON.parse(text), "data");
  const run = at(data, "run");
  const play = at(data, "leg", "play");
  const picked = at(run, "choice", String(at(run, "choice", "picked")));
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const stage = isData(play)
    ? `${play.phase}, turn ${play.turn}, ${list(play.darts).length} darts`
    : isData(at(run, "shop"))
      ? `shop, ${list(at(run, "shop", "offers")).filter((o) => o === null).length} sold`
      : `${at(run, "status")}, cards ${isData(at(run, "choice"))}, picked ${isData(picked)}`;
  const number = `${at(run, "number")} ${at(run, "provisional")}`;
  const start = `${number} ${list(at(run, "unlocked")).length} ${at(run, "style")}`;
  const things = [
    `stage ${stage}`,
    `stage start ${start}, playing ${isData(play)}`,
    `leg ${at(run, "leg")}, playing ${isData(play)}`,
  ];
  const style = at(run, "style");
  if (style !== undefined) {
    const where = isData(play) ? "in a leg" : isData(at(run, "shop")) ? "in the shop" : "between";
    things.push(`stage style ${style}, ${where}`);
  }
  const terms = at(run, "terms");
  if (terms !== undefined) {
    const where = isData(play) ? "in a leg" : "between";
    const lost = list(at(run, "results")).filter((r) => at(r, "won") === false);
    const here = lost.filter((r) => at(r, "leg") === at(run, "leg")).length;
    things.push(
      `stage night ${at(terms, "tier")}, hints ${at(terms, "hints")}, ${where}`,
      `stage lost ${lost.length}, this leg ${here}, ${where}, ${at(run, "status")}`,
    );
  }
  if (!isData(play)) return things;
  for (const id of list(at(run, "upgrades"))) {
    things.push(`upgrade ${id} ${at(run, "levels", String(id)) ?? 1}`);
  }
  // A twist can keep the hazards of the run away from the leg.
  const played = contentIn(text);
  for (const id of list(at(run, "hazards"))) {
    if (played.includes(String(id))) things.push(`hazard ${id}`);
  }
  things.push(`twist ${at(picked, "twist", "id")}`);
  things.push(`quirk ${at(picked, "quirk") ?? at(run, "foe", "quirk")}`);
  for (const [id, state] of Object.entries(isData(play.effects) ? play.effects : {})) {
    const states = perEffect.get(id) ?? new Set();
    perEffect.set(id, states);
    // A few states of each effect are enough. A counter would have one for every visit.
    const text = JSON.stringify(state);
    if (states.size < 4) states.add(text);
    if (states.has(text)) things.push(`state ${id} ${text}`);
  }
  return things;
}

/** What the save's leg is played with, or the one to come, in a line. */
export function playedWith({ text }: OldSave): string {
  const run = at(JSON.parse(text), "data", "run");
  const picked = at(run, "choice", String(at(run, "choice", "picked")));
  const list = (value: unknown): string => (Array.isArray(value) ? value.join(", ") : "") || "none";
  const levels = at(run, "levels");
  const raised = Object.entries(isData(levels) ? levels : {}).map(([id, n]) => `${id} at ${n}`);
  return [
    `upgrades ${list(at(run, "upgrades"))}${raised.length > 0 ? ` (${raised.join(", ")})` : ""}`,
    ...(at(run, "style") === undefined ? [] : [`style ${at(run, "style")}`]),
    ...(at(run, "terms") === undefined ? [] : [`night ${at(run, "terms", "tier")}`]),
    `hazards ${list(at(run, "hazards"))}`,
    `twist ${at(picked, "twist", "id") ?? "none"}`,
    `quirk ${at(picked, "quirk") ?? at(run, "foe", "quirk") ?? "none"}`,
  ].join("; ");
}

/**
 * Plays the save's leg to its end, or the next leg for a save between two, and says how it went: the
 * result, and a checksum of every dart that both players threw. The same hand plays it every time.
 */
export function endOf({ name, text }: OldSave): string {
  const session = load(text);
  if (session.run.status !== "playing") return session.run.status;
  if (session.between) {
    if (session.run.shop !== null) session.leaveShop();
    if (session.run.choice?.picked === null) {
      // One card or the other, by something that never changes.
      session.choose(name.length % 2 === 0 ? "riskier" : "safer");
    }
    session.nextLeg();
  }
  const hand = createHand(name, "plain");
  while (!session.between) {
    if (session.step(hand.input(session), STEP_MS).checkpoint) hand.next();
  }
  const { run, state } = session;
  const leg = state.match.legs.at(-1);
  const darts = (leg?.visits ?? []).flatMap((v) => [`${v.player}:`, ...v.darts.map(dartText)]);
  const result = run.results.at(-1);
  return [
    result?.won ? "won" : "lost",
    `${result?.darts} darts`,
    `${leg?.scores.join(" to ")} left`,
    `${run.gold} gold`,
    `${run.score} points`,
    `darts ${hash(darts.join(" "))}`,
  ].join(", ");
}

function dartText({ hit, scoreAfter, outcome }: Dart): string {
  return `${hit.ring}${hit.segment ?? ""}=${hit.score}>${scoreAfter}${outcome}`;
}

/** FNV-1a, so that no change to the game's own checksum touches the recorded ends. */
function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}
