import type { CareerApi } from "../api";
import { ATTRIBUTES, type Attribute, OVERALL_WEIGHTS } from "../player/attributes";
import type { EventKind } from "../tour/types";
import type { Activity, Career, DrillKind, DrillResult, MatchMode, Purchase } from "../types";
import { atHome } from "./careers";

/**
 * Runs a career by itself with a simple, sensible plan: train what lags behind, work while money is
 * short, rest when tired, go to the School once it is worth its fee, and buy what is affordable. For
 * tests and for `src/sim/career`.
 */
export interface Manager {
  /** Makes the next step: a decision, or going on. Every step is one the player could take. */
  step(career: Career): Career;
}

export interface ManagerOptions {
  /** How the match that is due is taken. Always simulated when left out. */
  readonly matches?: (career: Career) => Exclude<MatchMode, "join">;
  /** Plays the match at the board on, up to its end or a stop. Needed where any match is played. */
  readonly play?: (career: Career) => Career;
  /** Plays every training drill at the board, and says how it went. They go by themselves when left out. */
  readonly drill?: (career: Career) => DrillResult | null;
}

const DRILL_FOR: Readonly<Record<Attribute, DrillKind>> = {
  steadiness: "clock",
  rhythm: "hundred-at-twenty",
  grouping: "hundred-at-twenty",
  breath: "long-breath",
  finishing: "doubles-ladder",
  nerve: "pressure",
};

export function careerManager(api: CareerApi, options: ManagerOptions = {}): Manager {
  /** The week, or the next drill of it for somebody who plays them. */
  const playsOn = (career: Career): Career => {
    const next = api
      .weekSlots(career)
      .find((s) => s.kind === "activity" && s.done === null && s.activity.do === "train");
    return options.drill === undefined || next === undefined
      ? api.goOn(career)
      : api.startDrill(career, next.slot);
  };
  return {
    step(career) {
      const waits = api.waiting(career);
      switch (waits.kind) {
        case "match": {
          if (waits.atBoard) return options.play?.(career) ?? api.takeOn(career, "simulate");
          return api.takeOn(career, options.matches?.(career) ?? "simulate");
        }
        case "drill":
          return api.finishDrill(career, options.drill?.(career) ?? null);
        case "message": {
          const { id, cause } = waits.message;
          const answers = {
            invitation: "go",
            // It plans the opens by itself (`planned`), and `quietly` has none.
            "opens-ready": "later",
            school: worthSchool(api, career) ? "go" : "stay",
            "sponsor-offer": "sign",
            "card-won": "tour",
            job: career.money.account > 6000 ? "leave" : "keep",
            "short-of-money": career.belongings.job ? "skip" : "job",
            "in-debt": career.belongings.job ? "skip" : "job",
          } as const;
          const answer = answers[cause.type as keyof typeof answers];
          return api.answer(career, id, answer);
        }
        case "week":
          return career.week.stage === "plan" ? playsOn(planned(api, career)) : api.goOn(career);
      }
    },
  };
}

/**
 * Somebody who makes ordinary choices and thinks about none of them twice: the plan stays what the career
 * began with, every question gets the answer that comes first, and money goes wherever it is asked for.
 * So they play the opens once the inbox asks about them. What they do themselves is to plan the School
 * once it has written. An `untouched` plan gets neither.
 */
export function plainManager(
  api: CareerApi,
  options: ManagerOptions & { readonly untouched?: boolean } = {},
): Manager {
  const { step } = careerManager(api, options);
  return {
    step(career) {
      const waits = api.waiting(career);
      if (waits.kind === "message") {
        const { id, cause } = waits.message;
        if (options.untouched && cause.type === "opens-ready") return step(career);
        const [first] = api.viewMessage(career, waits.message).choices;
        return api.answer(career, id, first?.id ?? "");
      }
      if (waits.kind !== "week") return step(career);
      if (options.untouched || career.week.stage !== "plan") return api.goOn(career);
      const { enter } = career.plan;
      const knows = career.messages.some((m) => m.cause.type === "school-ahead");
      return knows && !enter.includes("school-first")
        ? api.setPlan(career, { enter: [...enter, "school-first"] })
        : api.goOn(career);
    },
  };
}

/**
 * Goes on until `until` with nothing but the pub league to play and the plan the career has: a season is
 * soon over that way.
 */
export function quietly(api: CareerApi, from: Career, until: (career: Career) => boolean): Career {
  const manager = careerManager(api);
  let career = api.setPlan(atHome(from), { enter: ["pub"] });
  while (!until(career)) {
    career = api.waiting(career).kind === "week" ? api.goOn(career) : manager.step(career);
  }
  return career;
}

function worthSchool(api: CareerApi, career: Career): boolean {
  return api.strength(career).average >= 72;
}

/** What stays in the account: without a card, the School's fee and a trip or two. */
const RESERVE = { card: 500, none: 1300 } as const;
/** From here on somebody without a card gets fresh for the School in week 1. */
const RESTS_FROM = 50;

function planned(api: CareerApi, career: Career): Career {
  // A week that has begun with a drill goes on as it was planned.
  if (career.week.done.length > 0) return career;
  let next = career;
  const { average } = api.strength(career);
  const card = api.player(career).card !== null;
  if (!card) {
    const enter: EventKind[] = ["pub", "open"];
    if (average > 60) enter.push("challenge");
    if (worthSchool(api, career)) enter.push("school-first");
    if (enter.some((k) => !next.plan.enter.includes(k))) next = api.setPlan(next, { enter });
  }
  const reserve = card ? RESERVE.card : RESERVE.none;
  for (const purchase of wishes(next, average)) {
    const { ok, price, weekly } = api.previewPurchase(next, purchase);
    if (ok && next.money.account > price + 20 * weekly + reserve) next = api.buy(next, purchase);
  }
  return api.setPlan(next, { thisWeek: weekFor(next, card) });
}

/** What lags behind most, by what it counts for, comes first. */
function weekFor(career: Career, card: boolean): readonly Activity[] {
  const { attributes, freshness, belongings, money, world } = career;
  const worth = (a: Attribute): number =>
    OVERALL_WEIGHTS[a] *
    (1 - attributes[a] / 100) ** 1.2 *
    (a === "rhythm" ? 0.35 : a === "grouping" ? 0.65 : 1);
  const order = [...ATTRIBUTES].sort((a, b) => worth(b) - worth(a));
  const train = (i: number): Activity => ({
    do: "train",
    drill: DRILL_FOR[order[i] ?? "grouping"],
  });
  const works = belongings.job && money.account < 3000;
  const tired = freshness < 60;
  if (!card && (world.week >= RESTS_FROM || world.week <= 2)) {
    return [train(0), { do: "rest" }, { do: "rest" }, { do: "rest" }, { do: "rest" }];
  }
  return [
    tired ? { do: "rest" } : train(0),
    works ? { do: "work" } : train(1),
    train(0),
    freshness < 85 ? { do: "rest" } : train(2),
    works && money.account < RESERVE.none ? { do: "work" } : train(1),
  ];
}

function wishes({ attributes, belongings }: Career, average: number): readonly Purchase[] {
  const { room, coach, physio } = belongings.next ?? belongings;
  const wanted: Purchase[] = [];
  if (room === "pub") wanted.push({ type: "room", room: "home" });
  if (room === "home") wanted.push({ type: "room", room: "own" });
  const attribute = [...ATTRIBUTES].sort((a, b) => attributes[a] - attributes[b])[0] ?? "grouping";
  // The best that can be had comes last, and stays.
  for (const level of [1, 2, 3] as const) {
    if ((coach?.level ?? 0) < level) wanted.push({ type: "coach", coach: { level, attribute } });
  }
  if (!physio && average > 70) wanted.push({ type: "physio", physio: true });
  if (belongings.travel === "cheap" && average > 80)
    wanted.push({ type: "travel", travel: "comfortable" });
  return wanted;
}
