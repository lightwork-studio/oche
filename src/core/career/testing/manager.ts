import type { CareerApi } from "../api";
import { ATTRIBUTES, type Attribute, OVERALL_WEIGHTS } from "../player/attributes";
import type { EventKind } from "../tour/types";
import type { Activity, Career, DrillKind, MatchMode, Purchase } from "../types";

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
  return {
    step(career) {
      const waits = api.waiting(career);
      switch (waits.kind) {
        case "match": {
          if (waits.atBoard) return options.play?.(career) ?? api.takeOn(career, "simulate");
          return api.takeOn(career, options.matches?.(career) ?? "simulate");
        }
        case "drill":
          return api.finishDrill(career, null);
        case "message": {
          const { id, cause } = waits.message;
          const answers = {
            invitation: "go",
            school: worthSchool(api, career) ? "go" : "stay",
            "sponsor-offer": "sign",
            "card-won": "tour",
            job: career.money.account > 6000 ? "leave" : "keep",
            "short-of-money": "skip",
          } as const;
          const answer = answers[cause.type as keyof typeof answers];
          return api.answer(career, id, answer);
        }
        case "week":
          return career.week.stage === "plan" ? api.goOn(planned(api, career)) : api.goOn(career);
      }
    },
  };
}

function worthSchool(api: CareerApi, career: Career): boolean {
  return api.strength(career).average >= 62;
}

function planned(api: CareerApi, career: Career): Career {
  let next = career;
  const { average } = api.strength(career);
  const card = api.player(career).card !== null;
  if (!card) {
    const enter: EventKind[] = ["pub", "open"];
    if (average > 60) enter.push("challenge");
    if (worthSchool(api, career)) enter.push("school-first");
    if (enter.some((k) => !next.plan.enter.includes(k))) next = api.setPlan(next, { enter });
  }
  for (const purchase of wishes(next, average)) {
    const { ok, price, weekly } = api.previewPurchase(next, purchase);
    if (ok && next.money.account > 2 * price + 30 * weekly + 500) next = api.buy(next, purchase);
  }
  return api.setPlan(next, { thisWeek: weekFor(next) });
}

/** What lags behind most, by what it counts for, comes first. */
function weekFor(career: Career): readonly Activity[] {
  const { attributes, freshness, belongings, money } = career;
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
  return [
    tired ? { do: "rest" } : train(0),
    works ? { do: "work" } : train(1),
    train(0),
    freshness < 85 ? { do: "rest" } : train(2),
    works && money.account < 900 ? { do: "work" } : train(1),
  ];
}

function wishes({ attributes, belongings }: Career, average: number): readonly Purchase[] {
  const { room, coach, physio, travel } = belongings;
  const wanted: Purchase[] = [];
  if (room === "pub") wanted.push({ type: "room", room: "home" });
  if (room === "home") wanted.push({ type: "room", room: "own" });
  const attribute = [...ATTRIBUTES].sort((a, b) => attributes[a] - attributes[b])[0] ?? "grouping";
  for (const level of [3, 2, 1] as const) {
    if ((coach?.level ?? 0) < level) wanted.push({ type: "coach", coach: { level, attribute } });
  }
  if (!physio && average > 70) wanted.push({ type: "physio", physio: true });
  if (travel === "cheap" && average > 80) wanted.push({ type: "travel", travel: "comfortable" });
  return wanted;
}
