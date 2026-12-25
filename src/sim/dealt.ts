import type { OpponentProfile } from "../core/ai/opponent";
import { GAME_CONTENT } from "../core/content/game";
import { drawHazards, type Ladder, PLACEHOLDER_LADDER } from "../core/content/ladder";
import type { ContentRegistry } from "../core/content/registry";
import { type ContentDef, maxLevel } from "../core/content/schema";
import { SHOP } from "../core/content/shop";
import { FIRST_STYLE, styleOf } from "../core/content/styles";
import { bonusId, TRAIT_DEFS } from "../core/content/traits";
import type { Effect } from "../core/effects/effect";
import { createRng, type Rng } from "../core/rng";
import type { DealtOpponent, OpponentChoice } from "../core/run/choice";
import { type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { setProgress } from "../core/run/sets";
import { createBot, DEFAULT_BOT } from "./bots";
import { playLeg, type SimOptions } from "./run";

/**
 * Dealt legs: single legs whose upgrades, levels, twist, hazards and quirk are drawn at random, to measure
 * what each is worth (`outliers.ts`).
 *
 * A run can't tell that well. An upgrade bought late turns up only in runs that got far, and the bot
 * buys good upgrades next to other good ones. Here nobody has to survive to a leg or choose anything:
 * every leg of the ladder is dealt as often, whatever the case holds, so the legs with an upgrade and
 * those without it differ by the upgrade alone.
 *
 * - **The leg.** One of the ladder's, with its venue, its hazard cap and who starts. Its hazards are
 *   up to as many of the venue's as a leg there has, each number as likely as the others.
 * - **The rival.** The one thing that isn't the ladder's: a player as strong as the bot
 *   (`EVEN_RIVALS`), so about half the legs are won. A leg that is always won or always lost shows no
 *   difference, and so every skill is measured with the same ruler.
 * - **The style.** The one the batch is for (`SimOptions.style`): the bot throws with it, and the case
 *   has its slots.
 * - **The case.** Full in half the legs, with two or three upgrades in the others, each at a random
 *   level. Half the cases are drawn from one trait, or full sets would hardly ever come up.
 * - **The set bonuses.** Switched off in half the legs. A set's worth is what its bonus adds to
 *   the same cards.
 * - **The quirk.** A habit, a strength or a house rule, any of them, in half the legs, whoever waits there in the
 *   game: a boss's rule is measured on every leg too.
 * - **The twist.** Any of them, in two legs of three, but none beside a house rule, as in the game.
 */
export interface DealtLeg {
  readonly won: boolean;
  /** The ladder index, from 0. */
  readonly leg: number;
  readonly upgrades: readonly string[];
  /** The levels of those above the first. */
  readonly levels: Readonly<Record<string, number>>;
  /** The trait the case was drawn from, or null for one drawn from everything. */
  readonly theme: string | null;
  /** The set bonuses the case reaches, by content ID, and whether the leg was played with them. */
  readonly sets: readonly string[];
  readonly bonuses: boolean;
  readonly twist: string | null;
  /** The opponent's habit, strength or house rule. */
  readonly quirk: string | null;
  /** The hazards the leg was played with. */
  readonly hazards: readonly string[];
}

/** What the command line calls a dealt leg where it names a probe, to replay one (`--probe dealt`). */
export const DEALT = "dealt";

/** Dealt legs in one task of a batch. */
export const DEALT_PER_TASK = 25;

/**
 * A rival as strong as the human bot of each skill, by the average and the checkout rate that win
 * about half of the dealt legs against it.
 */
export const EVEN_RIVALS: Readonly<Record<number, OpponentProfile>> = Object.freeze({
  1: { average: 34, checkoutRate: 0.1 },
  2: { average: 48, checkoutRate: 0.17 },
  3: { average: 61, checkoutRate: 0.25 },
  4: { average: 79, checkoutRate: 0.36 },
  5: { average: 90, checkoutRate: 0.42 },
});

/** The seed of the `index`th dealt leg (from 0) at `skill`. */
export function dealtSeed(base: string, skill: number, index: number): string {
  return `${base}/dealt/s${skill}/${index}`;
}

/** Deals and plays the leg of `seed`. */
export function playDealt(seed: string, skill: number, options: SimOptions = {}): DealtLeg {
  const base = options.ladder ?? PLACEHOLDER_LADDER;
  const content = options.content ?? GAME_CONTENT;
  const shop = options.shop ?? SHOP;
  const rng = createRng(`${seed}/deal`);
  const leg = rng.int(0, base.legs.length - 1);
  const { gear } = styleOf(options.style ?? FIRST_STYLE);
  const { upgrades, levels, theme } = dealCase(content, gear.slots, rng);
  const bonuses = rng.next() < 0.5;
  const twists = content.ofKind("twist");
  const some = rng.next() < 2 / 3 ? (twists[rng.int(0, twists.length - 1)]?.id ?? null) : null;
  const drawn = drawHazards(base, seed, leg);
  const hazards = pickSome(drawn, rng.int(0, drawn.length), rng);
  const quirks = (["habit", "strength", "rule"] as const).flatMap((kind) => content.ofKind(kind));
  const quirk = rng.next() < 0.5 ? quirks[rng.int(0, quirks.length - 1)] : undefined;
  const twist = quirk?.kind === "rule" ? null : some;

  const ladder = withoutHazards(base);
  const rival = evenRival(skill, quirk?.id ?? null);
  const played = bonuses ? content : withoutBonuses(content);
  const run: RunState = {
    ...startRun(seed, ladder, options.pipeline, played, { style: options.style ?? FIRST_STYLE }),
    leg,
    hazards,
    upgrades,
    levels,
    foe: twist === null ? rival : null,
    choice: twist === null ? null : cardWith(ladder, rival, twist, rng),
    // None of the ladder's tables dealt this.
    deal: null,
  };
  const session = resumeRunSession(
    { run, leg: null },
    { ...options, ladder, content: played, shop },
  );
  const bot = createBot(
    options.bot ?? DEFAULT_BOT,
    skill,
    createRng(`${seed}/bot/throw`),
    options.hurry,
  );
  const log = playLeg(session, bot);
  return {
    won: log.won,
    leg,
    upgrades,
    levels,
    theme,
    sets: setProgress(upgrades, content).flatMap((s) =>
      s.bonuses.filter((b) => b.active).map((b) => bonusId(s.trait, b.count)),
    ),
    bonuses,
    twist: log.twist,
    quirk: quirk?.id ?? null,
    hazards: log.hazards,
  };
}

function dealCase(
  content: ContentRegistry,
  slots: number,
  rng: Rng,
): Pick<DealtLeg, "upgrades" | "levels" | "theme"> {
  const all = content.ofKind("upgrade");
  const trait = TRAIT_DEFS[rng.int(0, TRAIT_DEFS.length - 1)]?.id;
  const theme = rng.next() < 0.5 ? (trait ?? null) : null;
  const pool: readonly ContentDef[] =
    theme === null ? all : all.filter((d) => d.traits?.some((t) => t === theme));
  const some = rng.next() < 0.5 ? slots : rng.int(Math.min(2, slots), Math.max(1, slots - 1));
  const count = Math.min(pool.length, some);
  const upgrades = pickSome(pool, count, rng).map((d) => d.id);
  const levels: Record<string, number> = {};
  for (const id of upgrades) {
    const level = rng.int(1, maxLevel(content.get(id)));
    if (level > 1) levels[id] = level;
  }
  return { upgrades, levels, theme };
}

function pickSome<T>(from: readonly T[], count: number, rng: Rng): T[] {
  const left = [...from];
  return Array.from({ length: count }, () => left.splice(rng.int(0, left.length - 1), 1)).flat();
}

/** A rival as strong as the bot of `skill`, with `quirk`. Any regular will do: it changes no dart. */
function evenRival(skill: number, quirk: string | null): DealtOpponent {
  const profile = EVEN_RIVALS[skill];
  if (profile === undefined) throw new RangeError(`no even rival for skill ${skill}`);
  return { opponent: "regular", ...profile, quirk, gold: 0 };
}

/** `rival` on a card with `twist`, its rolled numbers drawn as a card's are. */
function cardWith(ladder: Ladder, rival: DealtOpponent, twist: string, rng: Rng): OpponentChoice {
  const rolls = ladder.cards?.rolls[twist] ?? {};
  const numbers = Object.fromEntries(
    Object.entries(rolls).map(([name, { min, max }]) => [name, rng.int(min, max)]),
  );
  const card = { ...rival, twist: { id: twist, numbers } };
  // Nobody picks the riskier card, but a leg with a twist has one.
  return { safer: card, riskier: card, picked: "safer" };
}

const bare = new WeakMap<Ladder, Ladder>();

/** `ladder` with hazards that are dealt, not drawn: a run that has none would draw some. */
function withoutHazards(ladder: Ladder): Ladder {
  let known = bare.get(ladder);
  if (known === undefined) {
    known = {
      ...ladder,
      venues: ladder.venues.map((v) =>
        v.hazards === undefined ? v : { ...v, hazards: { ...v.hazards, perLeg: 0 } },
      ),
      legs: ladder.legs.map(({ hazards: _, ...leg }) => leg),
    };
    bare.set(ladder, known);
  }
  return known;
}

const plain = new WeakMap<ContentRegistry, ContentRegistry>();

/** `content` with set bonuses that do nothing. */
function withoutBonuses(content: ContentRegistry): ContentRegistry {
  let known = plain.get(content);
  if (known === undefined) {
    known = {
      ...content,
      createEffect: (id, instanceId, numbers): Effect =>
        content.get(id).kind === "bonus"
          ? { id: instanceId ?? id, priority: 0, initialState: null }
          : content.createEffect(id, instanceId, numbers),
    };
    plain.set(content, known);
  }
  return known;
}
