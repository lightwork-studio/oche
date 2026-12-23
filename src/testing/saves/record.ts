import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import type { Dart } from "../../core/match/match";
import { createRng, type Rng } from "../../core/rng";
import type { NewRun } from "../../core/run/run";
import { decodeRunSave, encodeRunSave, SAVE_VERSION } from "../../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../../core/run/session";
import { createHand, HANDS } from "./hand";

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
}

/**
 * What the runs start with, in turn, as `startRunSession` takes it. When a new version gives a run
 * another choice at its start, add a start for each value of it.
 */
const STARTS: readonly NewRun[] = [{}];

const LADDER = PLACEHOLDER_LADDER;
const STEP_MS = 1000 / 60;
/** Runs to choose the saves from, at least. There are more until one is won, up to three times that. */
const RUNS = 14;
/** How often a lost leg is tried again from its start, to see the rest of the ladder. */
const TRIES = 40;
/** The most saves in a set. */
const MOST = 48;
/** Steps between two saves within a visit, on average. */
const STEPS_PER_SAVE = 400;

/** Plays the runs and chooses the saves. The same code always makes the same set. */
export function recordSet(): SaveSet {
  const all: OldSave[] = [];
  let won = false;
  for (let i = 0; i < RUNS || (!won && i < 3 * RUNS); i++) {
    const end = climb(`v${SAVE_VERSION}-${i + 1}`, i, all);
    won ||= end === "won";
  }
  const saves = chooseSaves(all);
  return { version: SAVE_VERSION, saves, ends: endsOf(saves) };
}

export function endsOf(saves: readonly OldSave[]): Record<string, string> {
  return Object.fromEntries(saves.map((save) => [save.name, endOf(save)]));
}

const load = (text: string): RunSession =>
  resumeRunSession(decodeRunSave(text, LADDER), { ladder: LADDER });

/**
 * Plays one run as far up the ladder as it goes, puts a save of every stage into `out`, and says how
 * the run ended.
 */
function climb(seed: string, index: number, out: OldSave[]): string {
  const rng = createRng(`${seed}/record`);
  let session = startRunSession(seed, { ladder: LADDER }, STARTS[index % STARTS.length]);
  const keep = (stage: string): void => {
    const name = `${seed} leg ${session.run.leg + 1} ${stage}`;
    out.push({ name, text: encodeRunSave(session.save()) });
  };
  keep("start");
  let start = encodeRunSave(session.save());
  for (let tries = 0; ; ) {
    const style = HANDS[rng.int(0, HANDS.length - 1)] ?? "plain";
    const hand = createHand(`${seed}/${session.run.leg}/${tries}`, style);
    for (let i = 1; !session.between; i++) {
      const { checkpoint } = session.step(hand.input(session), STEP_MS);
      if (checkpoint) hand.next();
      const chance = checkpoint ? 0.15 : 1 / STEPS_PER_SAVE;
      if (!session.between && rng.next() < chance) keep(`try ${tries + 1} step ${i}`);
    }
    if (session.run.status === "lost") {
      if (tries === 0) keep("lost");
      // Every third run ends where it is lost. The others go back to the leg's start.
      if (index % 3 === 2 || ++tries > TRIES) return "lost";
      session = load(start);
      continue;
    }
    if (session.run.status === "won") {
      keep("won");
      return "won";
    }
    tries = 0;
    keep("shop");
    if (shopAround(session, rng)) keep("shop, bought");
    session.leaveShop();
    keep("after the shop");
    if (session.run.choice !== null) {
      session.choose(rng.next() < 0.5 ? "riskier" : "safer");
      keep("picked");
    }
    session.nextLeg();
    keep("start");
    start = encodeRunSave(session.save());
  }
}

/** Buys, sells and rerolls at random. Says whether anything changed. */
function shopAround(session: RunSession, rng: Rng): boolean {
  let changed = false;
  for (let i = 0; i < 8; i++) {
    const luck = rng.next();
    const { ok } = session.shop(
      luck < 0.6
        ? { type: "buy", item: { offer: rng.int(0, 2) } }
        : luck < 0.7
          ? { type: "buy", item: { staple: luck < 0.65 ? "fresh-flights" : "bar-towel" } }
          : luck < 0.85 || session.run.upgrades.length < 3
            ? { type: "reroll" }
            : { type: "sell", slot: rng.int(0, session.run.upgrades.length - 1) },
    );
    changed ||= ok;
  }
  return changed;
}

/**
 * The saves that show the most between them: each next one is the one with the most that no save
 * chosen so far has, until nothing is missing or the set is full. The stages of a run come before the
 * content, so every set has them all.
 */
function chooseSaves(all: readonly OldSave[]): OldSave[] {
  const perEffect = new Map<string, Set<string>>();
  const left = all.map((save) => ({ save, has: thingsIn(save.text, perEffect) }));
  const seen = new Set<string>();
  const chosen: OldSave[] = [];
  while (chosen.length < MOST) {
    let best = left[0];
    let most = 0;
    for (const entry of left) {
      const fresh = entry.has
        .filter((thing) => !seen.has(thing))
        .reduce((sum, thing) => sum + (thing.startsWith("stage") ? 100 : 1), 0);
      if (fresh > most) [best, most] = [entry, fresh];
    }
    if (best === undefined || most === 0) break;
    chosen.push(best.save);
    for (const thing of best.has) seen.add(thing);
  }
  return chosen;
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
  const things = [`stage ${stage}`, `leg ${at(run, "leg")}, playing ${isData(play)}`];
  if (!isData(play)) return things;
  for (const id of list(at(run, "upgrades"))) {
    things.push(`upgrade ${id} ${at(run, "levels", String(id)) ?? 1}`);
  }
  for (const id of list(at(run, "hazards"))) things.push(`hazard ${id}`);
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
