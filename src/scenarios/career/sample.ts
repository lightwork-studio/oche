import type { CareerApi, EventPreview } from "../../core/career/api";
import { sized } from "../../core/career/match/format";
import { QUIET_STAGE } from "../../core/career/match/pressure";
import { type Attribute, attributesOf } from "../../core/career/player/attributes";
import { expectedOf } from "../../core/career/player/form";
import { defended, ranking } from "../../core/career/ranking/ranking";
import { calendar, daysOf, planOf, weekIndex } from "../../core/career/tour/calendar";
import type { EntryCheck, EventDraw, EventId, EventPlan } from "../../core/career/tour/types";
import {
  type Activity,
  CAREER_VERSION,
  type Career,
  type MatchLine,
  type Message,
  type MessageCause,
  type MessageView,
  type MoneyLine,
  type Purchase,
  type PurchasePreview,
  type SeasonRecord,
  type SeasonResult,
  SLOTS,
  type WeekSlot,
} from "../../core/career/types";
import { personOf } from "../../core/career/world/find";
import { createRng } from "../../core/rng";
import { faceText } from "../../ui/career/face";
import { fullName, money, ordinal } from "../../ui/career/format";
import type { CareerSource, TourView } from "../../ui/career/source";
import { drawn, paymentsOf, winnerOf } from "./events";
import { fieldOf, linesOf, sampleWorld } from "./world";

/**
 * A made-up career for the test scenarios, behind the same functions the real one has. It only does
 * what the screens need to be tried out: slots change, events are entered, messages are answered, and
 * a week can be gone through to the next.
 */
export type SampleName =
  /** Third season, with a card, before a week with two Floor Events. */
  | "tour"
  /** The same week, with a match due in the third round of a Floor Event. */
  | "match"
  /** After the week, with its events over. */
  | "after"
  /** The first weeks, in the pub and without a card. */
  | "pub"
  /** A question waits for an answer. */
  | "asks";

const SEED = "sample";

export const sampleTour: TourView = {
  calendar,
  ranking,
  defended,
  personOf,
  drawOf: ({ running, draws }, event) =>
    running.find(({ id }) => id === event) ?? draws.find(({ id }) => id === event) ?? null,
};

export function sampleSource(name: SampleName): CareerSource {
  return { career: sampleCareer(name), api: sampleApi, tour: sampleTour };
}

const train = (drill: Extract<Activity, { do: "train" }>["drill"]): Activity => ({
  do: "train",
  drill,
});

export function sampleCareer(name: SampleName): Career {
  if (name === "match") return goToMatch(sampleCareer("tour"));
  if (name === "after")
    return finishWeek(sampleApi.takeOn(goToMatch(sampleCareer("tour")), "simulate"));
  const pub = name === "pub";
  const season = pub ? 1 : 3;
  const week = pub ? 6 : 11;
  const { world, matches } = sampleWorld({
    seed: SEED,
    season,
    week,
    player: pub
      ? {
          first: "Ada",
          last: "Fernley",
          nickname: "The Chalk",
          country: "ENG",
          age: 18,
          average: 44,
          nerve: 45,
        }
      : {
          first: "Ada",
          last: "Fernley",
          nickname: "The Chalk",
          country: "ENG",
          age: 20,
          average: 90.9,
          nerve: 62,
        },
    card: pub ? null : 2,
  });
  const now = matches.filter((m) => m.season === season);
  const values: Record<Attribute, number> = pub
    ? { steadiness: 27, rhythm: 31, grouping: 26, breath: 30, finishing: 26, nerve: 30 }
    : { steadiness: 84, rhythm: 78, grouping: 88, breath: 81, finishing: 71, nerve: 64 };
  const attributes = attributesOf((a) => values[a]);
  const place = placeOf(world);
  const messages = messagesFor(name, season, week, world.people[4]?.id ?? 1);
  return {
    version: CAREER_VERSION,
    step: 1,
    world: {
      ...world,
      entries: pub ? [] : [...entered(season, week, ["floor", "continental"]).slice(0, 5)],
    },
    look: {
      face: faceText({
        head: "long",
        build: "slim",
        skin: "warm",
        hair: "bob",
        hairColour: "chestnut",
        brows: "cocked",
        eyes: "dots",
        nose: "button",
        mouth: "wry",
        beard: "none",
        glasses: "none",
      }),
      shirt: "#8f2f36",
      walkOn: "#d49a35",
      hand: "right",
    },
    attributes,
    freshness: pub ? 91 : 64,
    form: 1.5,
    options: { difficulty: "professional", size: "normal", training: "normal" },
    money: {
      account: pub ? 215 : 12_480,
      lines: pub ? pubMoney(season, week) : tourMoney(now),
      season: pub
        ? { work: 660, living: -480 }
        : { prize: 22_750, tax: -4550, event: -3120, sponsor: 1200, living: -2750, coach: -900 },
    },
    plan: {
      standing: [
        train("doubles-ladder"),
        train("clock"),
        pub ? { do: "work" } : { do: "rest" },
        train("hundred-at-twenty"),
        { do: "rest" },
      ],
      thisWeek: null,
      enter: pub ? [] : ["floor"],
    },
    week: { ...FRESH_WEEK, opened: { attributes, freshness: 64, form: 1.5 } },
    lastWeek: {
      season,
      week: week - 1,
      done: [],
      gains: pub ? { steadiness: 0.8, finishing: 0.6 } : { finishing: 0.3, steadiness: 0.1 },
      freshness: [52, 64],
      form: [1, 1.5],
      money: [],
      matches: [],
      place: [place === null ? null : place + 6, place],
    },
    belongings: {
      job: pub,
      gear: {
        weight: "weight-23",
        grip: "grip-ring",
        length: "length-48",
        flight: "flight-standard",
      },
      owned: ["weight-23", "grip-ring", "length-48", "flight-standard", "weight-25"],
      room: pub ? "pub" : "home",
      travel: "cheap",
      coach: null,
      physio: false,
    },
    contracts: pub
      ? []
      : [
          {
            id: 1,
            sponsor: "Marrow & Sons, Loft Ladders",
            monthly: 400,
            goal: { kind: "quarter-finals", target: 3 },
            bonus: 1500,
            progress: 1,
            reached: false,
            paid: false,
            weeks: 9,
            runs: 40,
          },
        ],
    playedLegs: [],
    match: null,
    drill: null,
    messages,
    nextMessage: messages.length + 1,
    matches: now,
    events: [],
    meetings: metIn(matches),
    bests: {
      highestFinish: pub ? 40 : 161,
      bestLeg: pub ? 31 : 12,
      bestAverage: pub ? 51.2 : 104.6,
      most180s: pub ? null : 6,
      place: pub ? null : 97,
      drills: pub
        ? [{ drill: "clock", score: 87, season: 1, week: 4 }]
        : [
            { drill: "clock", score: 31, season: 3, week: 8 },
            { drill: "hundred-at-twenty", score: 143, season: 3, week: 6 },
            { drill: "one-two-one", score: 127, season: 2, week: 40 },
          ],
    },
    season: {
      won: now.filter((m) => m.won).length,
      lost: now.filter((m) => !m.won).length,
      stats: pub
        ? { legs: 0, darts: 0, points: 0, doubles: 0, doublesHit: 0, s180: 0, s140: 0, s100: 0 }
        : {
            legs: 171,
            darts: 3130,
            points: 91_187,
            doubles: 236,
            doublesHit: 83,
            s180: 41,
            s140: 96,
            s100: 204,
          },
      prize: pub ? 0 : 22_750,
      titles: [],
      results: resultsOf(now),
    },
    history: pub ? [] : HISTORY,
  };
}

const HISTORY: readonly SeasonRecord[] = [
  {
    season: 1,
    age: 18,
    difficulty: "professional",
    won: 31,
    lost: 28,
    average: 71.4,
    finishing: 0.24,
    s180: 9,
    overall: 58,
    place: null,
    card: false,
    prize: 1250,
    account: 640,
    titles: ["1:open-31"],
    best: { event: "1:open-31", kind: "open", round: "Winner", left: 0 },
  },
  {
    season: 2,
    age: 19,
    difficulty: "professional",
    won: 24,
    lost: 33,
    average: 83.9,
    finishing: 0.33,
    s180: 88,
    overall: 74,
    place: 97,
    card: true,
    prize: 38_500,
    account: 9310,
    titles: [],
    best: { event: "2:floor-19", kind: "floor", round: "Quarter-finals", left: 3 },
  },
];

const FRESH_WEEK = { stage: "plan", done: [], booked: [] } as const;

/** A match with both players' numbers, made up from its averages and its score. */
function withNumbers(match: MatchLine): MatchLine {
  const side = (average: number, legs: number, s180: number, finish: number | null) => ({
    average,
    firstNine: Math.round((average * 1.06 + legs) * 10) / 10,
    doubles: legs * 2 + 3,
    doublesHit: legs,
    s180,
    highestFinish: legs === 0 ? null : finish,
  });
  const { average, theirAverage, score, s180, highestFinish } = match;
  return {
    ...match,
    numbers: [
      side(average, score[0], s180, highestFinish),
      side(theirAverage, score[1], Math.max(0, Math.round((theirAverage - 86) / 4)), 84),
    ],
  };
}

/** The score against everybody in `matches`, on top of `before`. */
function metIn(matches: Career["matches"], before: Career["meetings"] = []): Career["meetings"] {
  const all = new Map(before.map((m) => [m.person, m]));
  for (const { opponent: person, won } of matches) {
    const met = all.get(person) ?? { person, won: 0, lost: 0 };
    all.set(person, { person, won: met.won + (won ? 1 : 0), lost: met.lost + (won ? 0 : 1) });
  }
  return [...all.values()];
}

/** The next events of `kinds`, from this week on. */
function entered(season: number, week: number, kinds: readonly string[]): readonly EventId[] {
  return calendar(season)
    .filter((p) => p.week >= week && kinds.includes(p.kind))
    .map((p) => p.id);
}

function placeOf(world: Career["world"]): number | null {
  return ranking(world, "world").find((l) => l.person === world.playerId)?.place ?? null;
}

function resultsOf(matches: Career["matches"]): readonly SeasonResult[] {
  return matches
    .filter((m) => !m.won)
    .map((m) => {
      const { rounds } = planOf(m.event);
      const at = rounds.findIndex((r) => r.name === m.round);
      return { event: m.event, kind: m.kind, round: m.round, left: rounds.length - at };
    })
    .sort((a, b) => a.left - b.left);
}

function tourMoney(matches: Career["matches"]): readonly MoneyLine[] {
  return matches
    .filter((m) => !m.won)
    .flatMap(({ season, week, event, round }): MoneyLine[] => {
      const prize = planOf(event).rounds.find((r) => r.name === round)?.loser ?? 0;
      return [
        { season, week, kind: "event", amount: -240, event },
        ...(prize === 0
          ? []
          : [
              { season, week, kind: "prize", amount: prize, event } as const,
              { season, week, kind: "tax", amount: -prize * 0.2, event } as const,
            ]),
        { season, week, kind: "living", amount: -250 },
      ];
    });
}

function pubMoney(season: number, week: number): readonly MoneyLine[] {
  return Array.from({ length: week - 1 }, (_, i): MoneyLine[] => [
    { season, week: i + 1, kind: "work", amount: 110 },
    { season, week: i + 1, kind: "living", amount: -80 },
  ]).flat();
}

function messagesFor(
  name: SampleName,
  season: number,
  week: number,
  somebody: number,
): readonly Message[] {
  const causes: readonly (readonly [MessageCause, boolean, string | null])[] =
    name === "pub"
      ? [
          [{ type: "welcome" }, true, null],
          [{ type: "first-180", event: `${season}:open-04` }, false, null],
        ]
      : [
          [{ type: "card-won", until: 3 }, true, null],
          [{ type: "ranking-mark", mark: 100, place: 97 }, true, null],
          [{ type: "sponsor-offer", offer: OFFER }, name !== "asks", name === "asks" ? null : "no"],
          [
            { type: "sponsor-goal", sponsor: "Marrow & Sons, Loft Ladders", bonus: 1500 },
            false,
            null,
          ],
          [
            { type: "draw", event: `${season}:floor-07`, round: "Last 128", opponent: somebody },
            false,
            null,
          ],
        ];
  return causes.map(([cause, read, answer], i) => ({
    id: i + 1,
    season,
    week: Math.max(1, week - causes.length + i + 1),
    cause,
    read,
    answer,
  }));
}

const OFFER = {
  id: 2,
  sponsor: "Pocket's Pickled Eggs",
  monthly: 650,
  goal: { kind: "ranking-place", target: 64 },
  bonus: 4000,
  progress: 0,
  reached: false,
  paid: false,
  weeks: 0,
  runs: 52,
} as const;

/** The week's first event, as far as `played` rounds. The player wins two matches and loses the third. */
function floorEvent({ world }: Career, played?: number): EventDraw {
  const you = world.playerId ?? 0;
  const plan = planOf(`${world.season}:floor-07`);
  return drawn(createRng(`${SEED}|now`), plan, (id) => personOf(world, id), {
    field: fieldOf(plan, world.people, you, SEED) ?? [],
    seeds: 32,
    who: you,
    wins: 2,
    ...(played === undefined ? {} : { played }),
  });
}

/** The match in the third round of the week's first event. */
function goToMatch(career: Career): Career {
  const { world } = career;
  const you = world.playerId ?? 0;
  const plan = planOf(`${world.season}:floor-07`);
  const draw = floorEvent(career, 2);
  const played = linesOf(plan, draw, you);
  const matches = draw.rounds[2]?.matches ?? [];
  const match = matches.findIndex((m) => m.a === you || m.b === you);
  const due = matches[match];
  if (due === undefined) return career;
  return {
    ...career,
    step: career.step + 1,
    matches: [...career.matches, ...played],
    meetings: metIn(played, career.meetings),
    events: [
      {
        event: plan.id,
        matches: played.map(withNumbers),
        place: [placeOf(world), null],
        over: false,
      },
    ],
    world: {
      ...world,
      running: [draw],
      due: {
        event: plan.id,
        round: 2,
        match,
        opponent: (due.a === you ? due.b : due.a) ?? 0,
        playerIsA: due.a === you,
        playerStarts: true,
      },
    },
    week: { ...career.week, stage: "playing", done: doneOf(career) },
  };
}

function doneOf(career: Career): Career["week"]["done"] {
  return sampleApi
    .weekSlots(career)
    .flatMap((s) =>
      s.kind === "event"
        ? []
        : [{ slot: s.slot, activity: s.activity, factor: 1, gains: { finishing: 0.3 } }],
    );
}

function finishWeek(career: Career): Career {
  const { world } = career;
  const mine = career.matches.filter((m) => m.season === world.season && m.week === world.week);
  const plan = planOf(`${world.season}:floor-07`);
  const ended = world.running.some(({ id }) => id === plan.id) ? floorEvent(career) : null;
  const final = ended?.rounds.at(-1)?.matches[0];
  const after = {
    ...world,
    week: world.week + 1,
    entries: world.entries.filter((id) => planOf(id).week > world.week),
    running: [],
    ...(ended === null
      ? {}
      : {
          draws: [...world.draws, ended],
          results: [
            ...world.results,
            {
              id: plan.id,
              kind: plan.kind,
              at: weekIndex(plan.season, plan.week),
              winner: final === undefined ? null : winnerOf(final),
              finalist: null,
              through: [],
              payments: paymentsOf(plan, ended),
            },
          ],
        }),
  };
  const { attributes, freshness, form } = career;
  return {
    ...career,
    step: career.step + 1,
    world: after,
    events: career.events.map((e) => ({
      ...e,
      place: [e.place[0], placeOf(after)] as const,
      over: true,
    })),
    week: { ...FRESH_WEEK, opened: { attributes, freshness, form } },
    plan: { ...career.plan, thisWeek: null },
    lastWeek: {
      season: world.season,
      week: world.week,
      done: career.week.done,
      gains: { finishing: 0.6, nerve: 0.2 },
      freshness: [career.freshness, 46],
      form: [1.5, 1.8],
      money: [],
      matches: mine,
      place: [placeOf(world), placeOf(after)],
    },
  };
}

function change(career: Career, to: Partial<Career>): Career {
  return { ...career, ...to, step: career.step + 1 };
}

const unwanted = (): never => {
  throw new Error("the sample career can't do this");
};

function previewEvent(career: Career, event: EventId): EventPreview {
  const plan = planOf(event);
  const entry = entryOf(career, plan);
  const cost = {
    entry: plan.kind === "open" ? 20 : 0,
    travel: plan.stage ? 180 : 90,
    hotel: daysOf(plan).length * 75,
  };
  const total = cost.entry + cost.travel + cost.hotel;
  return {
    plan,
    entry,
    cost,
    total,
    slots: daysOf(plan).length,
    freshness: 6 * daysOf(plan).length,
    ok: entry.ok && total <= career.money.account,
    why: !entry.ok ? "entry" : total > career.money.account ? "money" : null,
  };
}

function entryOf(career: Career, plan: EventPlan): EntryCheck {
  const { world } = career;
  const you = personOf(world, world.playerId ?? 0);
  const no = (why: Extract<EntryCheck, { ok: false }>["why"]): EntryCheck => ({ ok: false, why });
  if (world.entries.includes(plan.id)) return { ok: true, route: "field", entered: true };
  if (plan.week < world.week) return no("started");
  switch (plan.kind) {
    case "floor":
    case "open-draw":
      return you.card === null ? no("needs-card") : { ok: true, route: "field", entered: false };
    case "continental":
    case "winter-masters":
    case "groups":
    case "world":
      return you.card === null
        ? no("needs-card")
        : { ok: true, route: "qualifier", entered: false };
    case "challenge":
    case "open":
    case "school-first":
    case "school-final":
      return you.card === null ? { ok: true, route: "field", entered: false } : no("has-card");
    case "next":
      return you.age > 24 ? no("too-old") : { ok: true, route: "field", entered: false };
    case "thursday":
    case "thursday-final":
      return no("not-invited");
    case "pub":
      return you.card === null ? { ok: true, route: "field", entered: true } : no("has-card");
    default:
      return no("not-qualified");
  }
}

const SHOP: readonly (readonly [Purchase, Omit<PurchasePreview, "owned" | "ok" | "why">])[] = [
  [
    { type: "gear", gear: "weight-25" },
    {
      name: "25 grams",
      text: "Heavier darts. A calmer hand, and less forgiving when you miss.",
      price: 45,
      weekly: 0,
      brings: { steadiness: 2 },
    },
  ],
  [
    { type: "gear", gear: "flight-slim" },
    {
      name: "Slim flights",
      text: "Less in the way of the next dart.",
      price: 12,
      weekly: 0,
      brings: { grouping: 1 },
    },
  ],
  [
    { type: "coach", coach: { level: 1, attribute: "finishing" } },
    {
      name: "A coach for the doubles",
      text: "Finishing trains faster. Shouts a little.",
      price: 0,
      weekly: 90,
      brings: {},
    },
  ],
  [
    { type: "coach", coach: { level: 3, attribute: "nerve" } },
    {
      name: "A coach with a title",
      text: "Has stood up there. Nerve trains much faster.",
      price: 0,
      weekly: 400,
      brings: {},
    },
  ],
  [
    { type: "room", room: "own" },
    {
      name: "A practice room of your own",
      text: "Two boards, good light and nobody asking for change.",
      price: 14_000,
      weekly: 120,
      brings: {},
    },
  ],
  [
    { type: "travel", travel: "comfortable" },
    {
      name: "The good train",
      text: "A seat, a table and a night's sleep. You arrive fresher.",
      price: 0,
      weekly: 60,
      brings: {},
    },
  ],
  [
    { type: "physio", physio: true },
    {
      name: "Physio",
      text: "Freshness comes back faster.",
      price: 0,
      weekly: 75,
      brings: {},
    },
  ],
];

function viewMessage(career: Career, { cause }: Message): MessageView {
  const plain = (from: string, title: string, text: string): MessageView => ({
    from,
    title,
    text,
    choices: [],
  });
  const eventName = (id: EventId): string => planOf(id).name;
  switch (cause.type) {
    case "welcome":
      return plain("Mum", "Good luck", "There is soup in the freezer. Don't lean on the oche.");
    case "draw":
      return plain(
        "Tour office",
        `Draw for ${eventName(cause.event)}`,
        `You start in the ${cause.round.toLowerCase()} against ${fullName(personOf(career.world, cause.opponent))}. Practice boards open at ten.`,
      );
    case "card-won":
      return plain(
        "Tour office",
        "Your Circuit Card",
        `It is good until season ${cause.until}. Don't lose it, they cost us 40p each.`,
      );
    case "ranking-mark":
      return plain(
        "Mum",
        `The first ${cause.mark}!`,
        `${ordinal(cause.place)} in the whole world. I told the butcher.`,
      );
    case "sponsor-goal":
      return plain(
        cause.sponsor,
        "Goal reached",
        `${money(cause.bonus)} are on their way. The ladders are flying off the shelves.`,
      );
    case "sponsor-offer":
      return {
        from: cause.offer.sponsor,
        title: "A word about eggs",
        text: `We would like our name on your sleeve. ${money(cause.offer.monthly)} every four weeks, and ${money(cause.offer.bonus)} more if you reach ${ordinal(cause.offer.goal.target)} place within a year.`,
        choices: [
          { id: "yes", label: "Sign" },
          { id: "no", label: "No, thank you" },
        ],
      };
    case "first-180":
      return plain(
        "The Crooked Billet",
        "One hundred and eighty",
        "Your first. The board has been signed, the wall next to it as well.",
      );
    default:
      return plain("Tour office", "A note", "Nothing you need to do.");
  }
}

export const sampleApi: CareerApi = {
  create: () => sampleCareer("pub"),
  waiting(career) {
    if (career.world.due !== null) return { kind: "match", atBoard: career.match !== null };
    const asks = career.messages.find(
      (m) => m.answer === null && viewMessage(career, m).choices.length > 0,
    );
    return asks === undefined ? { kind: "week" } : { kind: "message", message: asks };
  },
  goOn(career) {
    if (sampleApi.waiting(career).kind !== "week") return career;
    const first = `${career.world.season}:floor-07`;
    return career.week.stage === "plan" &&
      career.world.entries.includes(first) &&
      career.world.week === 11
      ? goToMatch(career)
      : finishWeek({ ...career, week: { ...career.week, done: doneOf(career) } });
  },
  goToNextEvent: (career) => sampleApi.goOn(career),
  weekSlots(career) {
    const { world, plan, week } = career;
    const activities = plan.thisWeek ?? plan.standing;
    const events = world.entries
      .map(planOf)
      .filter((p) => p.week === world.week)
      .flatMap((p) => daysOf(p).map(() => p.id))
      .slice(0, SLOTS);
    return Array.from({ length: SLOTS }, (_, slot): WeekSlot => {
      const event = events[slot - (SLOTS - events.length)];
      if (event !== undefined) return { kind: "event", slot, event };
      return {
        kind: "activity",
        slot,
        activity: activities[slot] ?? { do: "rest" },
        done: week.done.find((d) => d.slot === slot) ?? null,
      };
    });
  },
  setSlot(career, slot, activity, which) {
    const now =
      which === "week" ? (career.plan.thisWeek ?? career.plan.standing) : career.plan.standing;
    const next = now.map((a, i) => (i === slot ? activity : a));
    return change(career, {
      plan: { ...career.plan, [which === "week" ? "thisWeek" : "standing"]: next },
    });
  },
  setPlan: (career, plan) => change(career, { plan: { ...career.plan, ...plan } }),
  previewSlot(career, activity) {
    if (activity.do === "work")
      return { gains: {}, freshness: -4, money: 110, ok: career.belongings.job };
    if (activity.do === "rest") return { gains: {}, freshness: 14, money: 0, ok: true };
    const gains: Record<typeof activity.drill, Partial<Record<Attribute, number>>> = {
      clock: { steadiness: 0.6 },
      "hundred-at-twenty": { grouping: 0.4, rhythm: 0.3 },
      "doubles-ladder": { finishing: 0.7 },
      "one-two-one": { finishing: 0.5 },
      pressure: { nerve: 0.6 },
      "long-breath": { breath: 0.6 },
      "practice-match": { grouping: 0.2, finishing: 0.2, nerve: 0.2 },
    };
    return { gains: gains[activity.drill], freshness: -6, money: 0, ok: true };
  },
  previewEvent,
  enter: (career, event) =>
    change(career, { world: { ...career.world, entries: [...career.world.entries, event] } }),
  leave: (career, event) =>
    change(career, {
      world: { ...career.world, entries: career.world.entries.filter((e) => e !== event) },
    }),
  due(career) {
    const { due } = career.world;
    if (due === null) return null;
    const event = planOf(due.event);
    const round = event.rounds[due.round];
    if (round === undefined) return null;
    const opponent = personOf(career.world, due.opponent);
    return {
      event,
      round,
      opponent,
      meeting: career.meetings.find((m) => m.person === opponent.id) ?? null,
      setup: {
        length: sized(round.length, career.options.size),
        firstStarter: 0,
        attributes: career.attributes,
        shape: sampleApi.shape(career),
        opponent: null,
        stage: QUIET_STAGE,
      },
    };
  },
  takeOn(career, mode) {
    const { due } = career.world;
    if (due === null || mode !== "simulate") return career;
    const plan = planOf(due.event);
    const entries = career.world.entries.filter((e) => e !== due.event);
    const draw = floorEvent(career, due.round + 1);
    const match = linesOf(plan, draw, career.world.playerId ?? 0).at(-1);
    if (match === undefined) return career;
    return change(career, {
      world: { ...career.world, due: null, entries, running: [draw] },
      matches: [...career.matches, { ...match, simulated: true }],
      events: career.events.map((e) => ({
        ...e,
        matches: [...e.matches, withNumbers({ ...match, simulated: true })],
      })),
      meetings: metIn([match], career.meetings),
      money: {
        ...career.money,
        lines: [
          ...career.money.lines,
          { season: 3, week: 11, kind: "event", amount: -165, event: due.event },
          { season: 3, week: 11, kind: "prize", amount: 2000, event: due.event },
          { season: 3, week: 11, kind: "tax", amount: -400, event: due.event },
        ],
      },
    });
  },
  keepMatch: unwanted,
  giveUp: unwanted,
  startDrill: unwanted,
  keepDrill: unwanted,
  finishDrill: unwanted,
  read: (career, id) =>
    change(career, {
      messages: career.messages.map((m) => (m.id === id ? { ...m, read: true } : m)),
    }),
  answer: (career, id, choice) =>
    change(career, {
      messages: career.messages.map((m) =>
        m.id === id ? { ...m, read: true, answer: choice } : m,
      ),
    }),
  viewMessage,
  previewPurchase(career, purchase) {
    const known = SHOP.find(([p]) => JSON.stringify(p) === JSON.stringify(purchase))?.[1];
    if (known === undefined) return unwanted();
    const owned = purchase.type === "gear" && career.belongings.owned.includes(purchase.gear);
    const same =
      (purchase.type === "gear" && Object.values(career.belongings.gear).includes(purchase.gear)) ||
      (purchase.type === "physio" && career.belongings.physio) ||
      (purchase.type === "travel" && career.belongings.travel === purchase.travel);
    const name = purchase.type === "coach" && purchase.coach?.level === 3;
    const why = same
      ? "same"
      : !owned && known.price > career.money.account
        ? "money"
        : name
          ? "name"
          : null;
    return { ...known, owned, ok: why === null, why };
  },
  buy(career, purchase) {
    const { price } = sampleApi.previewPurchase(career, purchase);
    const b = career.belongings;
    const belongings =
      purchase.type === "gear"
        ? {
            ...b,
            owned: [...b.owned, purchase.gear],
            gear: { ...b.gear, [purchase.gear.split("-")[0] ?? "weight"]: purchase.gear },
          }
        : { ...b, [purchase.type]: purchase[purchase.type as never] };
    return change(career, {
      belongings,
      money: { ...career.money, account: career.money.account - price },
    });
  },
  shop: () => SHOP.map(([purchase]) => purchase),
  setOptions: (career, options) => change(career, { options: { ...career.options, ...options } }),
  player: ({ world }) => personOf(world, world.playerId ?? 0),
  playingAttributes: ({ attributes }) => attributes,
  shape: ({ form, freshness, options }) => ({
    form,
    freshness,
    age: 20,
    difficulty: options.difficulty,
  }),
  strength: ({ attributes }) => ({ ...expectedOf(attributes), nerve: 60 }),
};
