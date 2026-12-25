import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { tierLadder } from "../../core/content/tiers";
import { dealKey } from "../../core/run/deal";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { type RunSession, resumeRunSession } from "../../core/run/session";
import type { OldSave } from "./record";

/**
 * What the game has to make of an old save: what the file held, under today's names, and for every
 * field that came later the value that version played with. All of it is written here by hand, from
 * the game's code of that time and not from the migrations (`core/run/save.ts`), which are what it
 * checks. So a wrong number in a migration shows as a wrong number, and not only as a leg that ends
 * otherwise.
 *
 * **A new save version** that adds, renames or reshapes a field gets its step here too. Until then the
 * test names the field that nobody expected.
 */

type Data = Record<string, unknown>;

/** What a save holds, as plain data. */
export interface SaveData {
  readonly run: Data;
  readonly leg: Data | null;
}

/** The strengths of versions 6 to 10. */
const STRENGTHS: Readonly<Record<string, readonly [average: number, checkoutRate: number]>> = {
  regular: [40, 0.15],
  "pool-shark": [46, 0.18],
  landlady: [52, 0.21],
  deckhand: [56, 0.24],
  "net-mender": [62, 0.27],
  "ferry-captain": [61, 0.27],
  "tide-caller": [67, 0.3],
  harbourmaster: [66, 0.3],
  "lamp-keeper": [72, 0.33],
  "lift-attendant": [70, 0.32],
  "piste-basher": [76, 0.35],
  "ski-instructor": [75, 0.35],
  "mountain-guide": [81, 0.38],
  "lodge-keeper": [80, 0.38],
  "avalanche-warden": [86, 0.41],
};

/** Who versions 6 to 10 had on the legs without cards, which are the first three. */
const FIRST_OPPONENTS = ["regular", "pool-shark", "landlady"];
const LEGS_UP_TO_10 = 9;

/** The numbers of the hazards and twists of versions 6 to 8, which didn't save them. */
const NUMBERS_UP_TO_8: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "spinning-board": { visitsPerLevel: 2, degPerSecond: 7 },
  "shrinking-bull": { visitsPerLevel: 2, factor: 0.8 },
  "power-cut": { visitsPerLevel: 2, flickerPerLevel: 0.34 },
  "sticky-floor": { visitsPerLevel: 2, lagMsPerLevel: 70 },
  "shuffled-numbers": { visitsPerLevel: 2, swapsPerLevel: 2 },
  "last-call": { visitsPerLevel: 2, factor: 0.8 },
  "happy-hour": { goldFactor: 2, visits: 5 },
  "short-leg": { startScore: 301 },
  "long-night": { startScore: 701 },
  "bounty-segment": { gold: 4, score: 0 },
};

/** The highest level of a hazard in versions 6 to 8, for the legs of each of the three venues. */
const CAPS_UP_TO_8 = [2, 2, 2, 3, 3, 3, 4, 4, 4];

/** Everything the shop of version 9 had. All of it was open to everybody. */
const UPGRADES_OF_9 = [
  ...["fresh-flights", "bar-towel", "fat-wire", "wide-lane", "dinner-plate", "bullseye-lens"],
  ...["chalk-line", "plumb-bob", "friendly-neighbour", "old-faithful", "lodestone-tips"],
  ...["needle-point", "chalked-fingers", "firm-grip", "first-of-the-night", "closing-in"],
  ...["deep-lungs", "slow-pulse", "second-wind", "hot-hand", "sea-legs", "ice-in-the-veins"],
  ...["fast-start", "day-shift", "brass-barrels", "house-rules", "spare-flight", "lucky-bounce"],
  ...["cannonballs", "top-shelf-only", "wild-double", "pint-money", "bull-market", "prize-cheque"],
  ...["gold-watch", "tab-runner", "silver-service", "same-again", "tip-jar", "crowd-pleaser"],
  ...["encore", "golden-arrows"],
];

/** What versions 6 to 11 played every run with: three plain darts a visit, and four slots. */
const STYLE_UP_TO_11 = {
  style: "house-darts",
  gear: {
    ...{ darts: 3, slots: 4, sway: 1, hazards: 1 },
    ...{ treble: 1, double: 1, outerBull: 1, bull: 1 },
  },
};

/**
 * What versions 6 to 12 played every run on: the ladder as it is written, with the checkout shown, no leg
 * to lose, and a score that nothing multiplies.
 */
const TERMS_UP_TO_12 = {
  ...{ tier: "thursday", hints: true, spares: 0 },
  ...{ tierScore: 1, hintsScore: 1, wage: 1 },
};

/** What today's game holds once it has loaded `data`, a save of `version`. */
export function inTodaysWords(version: number, data: SaveData): SaveData {
  let { run, leg } = data;
  if (version < 7) run = { ...run, choice: withCards(run.choice, namedById) };
  if (version < 8) run = { ...run, levels: {} };
  if (version < 9 && leg !== null) leg = { ...leg, numbers: numbersUpTo8(run) };
  if (version < 10) {
    const results = run.results as readonly Data[];
    run = {
      ...run,
      number: 1,
      provisional: true,
      unlocked: UPGRADES_OF_9,
      results: results.map((result) => ({ ...result, tally: null })),
    };
    if (leg !== null) {
      // All that the leg has paid, since nobody noted which part of it was the upgrades'.
      const play = leg.play as Data & { economy: Record<string, number> };
      const { gold = 0, crowd, streak } = play.economy;
      leg = {
        ...leg,
        play: { ...play, basePay: { gold: gold - Number(run.gold), crowd, streak } },
      };
    }
  }
  if (version < 11) {
    const own = FIRST_OPPONENTS[Number(run.leg)] ?? "";
    run = {
      ...run,
      legs: LEGS_UP_TO_10,
      foe: run.choice === null ? { opponent: own, ...strengthOf(own), gold: 0 } : null,
      choice: withCards(run.choice, (card) => ({ ...card, ...strengthOf(String(card.opponent)) })),
    };
  }
  if (version < 12) run = { ...run, ...STYLE_UP_TO_11 };
  if (version < 13) {
    // No leg was played twice, so the results are those of the ladder's legs from the first on.
    const results = run.results as readonly Data[];
    const numbered = results.map((result, leg) => ({ ...result, leg }));
    run = { ...run, terms: TERMS_UP_TO_12, results: numbered };
  }
  if (version < 15) run = { ...run, id: `${run.number}${run.provisional ? "?" : ""} ${run.seed}` };
  // A run in play goes on up today's ladder.
  if (run.status === "playing") run = { ...run, legs: PLACEHOLDER_LADDER.legs.length };
  // The tables that dealt the leg are only named while they are today's (`core/run/deal.ts`).
  // Every night has its own, as it bends the ladder.
  const { tier } = run.terms as { tier: string };
  const today = dealKey(tierLadder(PLACEHOLDER_LADDER, tier), GAME_CONTENT);
  return { run: { ...run, deal: run.deal === today ? today : null }, leg };
}

function strengthOf(opponent: string): Data {
  const [average, checkoutRate] = STRENGTHS[opponent] ?? [];
  return { average, checkoutRate, quirk: null };
}

/** The two cards, each changed by `change`, or null for a leg without cards. */
function withCards(choice: unknown, change: (card: Data) => Data): Data | null {
  if (choice === null) return null;
  const { riskier, safer, picked } = choice as { riskier: Data; safer: Data; picked: unknown };
  return { riskier: change(riskier), safer: change(safer), picked };
}

/** Version 6 had the opponent's name and strength on the card. Their ID is the name they had then. */
function namedById({ opponent, ...card }: Data): Data {
  const { name } = opponent as { name: string };
  return { ...card, opponent: name.toLowerCase().replaceAll(" ", "-") };
}

function numbersUpTo8(run: Data): Data {
  const cap = CAPS_UP_TO_8[Number(run.leg)];
  const choice = run.choice as Record<string, Data> | null;
  const twist = choice?.[String(choice.picked)]?.twist as { id: string; numbers: Data } | undefined;
  return {
    ...Object.fromEntries(
      (run.hazards as string[]).map((id) => [id, { ...NUMBERS_UP_TO_8[id], cap }]),
    ),
    ...(twist === undefined
      ? {}
      : { [twist.id]: { ...NUMBERS_UP_TO_8[twist.id], ...twist.numbers } }),
  };
}

/** Every place where `now` isn't as `expected`, both ways: a field too many counts too. */
export function differences(expected: unknown, now: unknown, path = ""): string[] {
  if (
    typeof expected === "object" &&
    expected !== null &&
    typeof now === "object" &&
    now !== null
  ) {
    const [a, b] = [expected as Data, now as Data];
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) =>
      differences(a[key], b[key], path === "" ? key : `${path}.${key}`),
    );
  }
  if (Object.is(expected, now)) return [];
  return [`${path} should be ${JSON.stringify(expected)} and is ${JSON.stringify(now)}`];
}

const OPTIONS = { ladder: PLACEHOLDER_LADDER };
export const load = (text: string): RunSession =>
  resumeRunSession(decodeRunSave(text, OPTIONS.ladder), OPTIONS);

/** What a save holds, as it is in its file. */
const plain = (data: unknown): SaveData => JSON.parse(JSON.stringify(data));

/** What is wrong with the save before its leg goes on. */
export function changesIn(save: OldSave, version: number): string[] {
  const file = JSON.parse(save.text);
  if (file.version !== version) return [`is of version ${file.version}`];
  const session = load(save.text);
  const now = plain(session.save());
  const expected = inTodaysWords(version, file.data);
  // A run between two legs may start the next one as it loads.
  const wrong = differences(expected, file.data.leg === null ? { ...now, leg: null } : now);
  if (wrong.length > 0) return wrong.slice(0, 5);
  const again = encodeRunSave(session.save());
  return encodeRunSave(load(again).save()) === again ? [] : ["changes when it is saved again"];
}

/** The problems `check` finds in the saves, each with the name of its save. */
export function problemsIn(
  saves: readonly OldSave[],
  check: (save: OldSave) => string[],
): string[] {
  return saves.flatMap((save) => {
    try {
      return check(save).map((problem) => `${save.name}: ${problem}`);
    } catch (error) {
      return [`${save.name}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
}
