import { type CareerApi, CareerError, type SlotPreview, type Waiting } from "./api";
import {
  type DrillKept,
  drillSeed,
  goesOn,
  startDrill as openDrill,
  restoreDrill,
  snapshotDrill,
} from "./drills/drill";
import { partnerAtBoard, partnersFor } from "./drills/partners";
import { STARTING_ATTRIBUTES } from "./player/attributes";
import { strengthOf } from "./player/form";
import { readDrillResult, readLook, readNotes, readOptions, readPlan } from "./save/read";
import type { TourApi } from "./tour/api";
import { planOf, WEEKS } from "./tour/calendar";
import {
  type Activity,
  CAREER_VERSION,
  type Career,
  type DrillKind,
  type DrillResult,
  type Message,
  type MessageCause,
  type NewCareer,
  SLOTS,
} from "./types";
import { accept, enter, enterPlanned, leave, previewEvent, previewLeave } from "./week/entries";
import { TOUR_KINDS } from "./week/events";
import { choicesOf, openQuestion, tell, viewMessage } from "./week/messages";
import { DAY_WAGE, FIRST_MONEY, NO_MONEY, pay } from "./week/money";
import { giveUp, keepMatch, setupFor, takeOn } from "./week/oche";
import { placeOf, playerOf, playingAttributes, shapeOf, strengthNow } from "./week/self";
import { FIRST_BELONGINGS, kindOf, previewOf, stock, withPurchase } from "./week/shop";
import { drillFactor } from "./week/training";
import { beginWeek, doSlot, EMPTY_SEASON, endWeek, settled, weekSlots } from "./week/week";
import { personOf } from "./world/find";
import { round1, round2, round3 } from "./world/people";
import type { PersonId } from "./world/types";

/**
 * A career, week by week: what a week does to the player and what the player may do in it. The living
 * tour under it is `TourApi`'s. Everything here happens to one person in it.
 *
 * **The order of a week.** In the stage `plan` slots can be changed and drills played. `goOn` then does
 * what is left of them by itself, and the stage is `playing`: the tour plays until the player's match
 * is due, and again after it, until the week is over. Then it is paid and counted, and the next week
 * waits at `plan`.
 *
 * **Nothing twice.** Everything that brings something first marks that it is taken: a slot is in
 * `week.done`, a drill takes its slot with the first dart, and a match is only ever the one the tour
 * waits for. So a career that is loaded again can only go on.
 */

/** The standing plan a career starts with. What comes first stays when events take slots. */
export const FIRST_PLAN: readonly Activity[] = Object.freeze([
  { do: "train", drill: "practice-match" },
  { do: "work" },
  { do: "train", drill: "hundred-at-twenty" },
  { do: "rest" },
  { do: "work" },
] as const);

export function careerApi(tour: TourApi): CareerApi {
  const goOn = (career: Career): Career => {
    if (waiting(career).kind !== "week") return career;
    const begun = career.week.stage === "plan" ? beginWeek(tour, career) : career;
    const next = settled(tour, begun, tour.playOn(begun.world));
    const { season, week, due } = next.world;
    if (season !== begun.world.season || week !== begun.world.week) {
      return endWeek(tour, next, begun.world);
    }
    // The draw is news once in an event. A league night has none.
    if (due === null || next.matches.some((m) => m.event === due.event)) return next;
    const { kind, rounds } = planOf(due.event);
    if (kind === "pub") return next;
    const { event, opponent } = due;
    return tell(next, { type: "draw", event, round: rounds[due.round]?.name ?? "", opponent });
  };

  return {
    create: (player) => create(tour, player),
    waiting,
    goOn: step(goOn),
    goToNextEvent(career) {
      let next = career;
      for (let weeks = 0; weeks < WEEKS && waiting(next).kind === "week"; ) {
        const { week } = next.world;
        next = step(goOn)(next);
        if (next.world.week !== week) weeks++;
      }
      return next;
    },

    weekSlots: (career) => weekSlots(tour, career),
    setSlot: step((career, slot, activity, which) => {
      if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) {
        throw new CareerError(`a week has no slot ${slot}`);
      }
      const { standing, thisWeek } = career.plan;
      const from = which === "standing" ? standing : (thisWeek ?? standing);
      const changed = from.map((a, i) => (i === slot ? activity : a));
      return changePlan(
        tour,
        career,
        which === "standing" ? { standing: changed } : { thisWeek: changed },
      );
    }),
    setPlan: step((career, change) => changePlan(tour, career, change)),
    previewSlot,

    previewEvent: (career, event) => previewEvent(tour, career, event),
    previewLeave: (career, event) => previewLeave(tour, career, event),
    enter: step((career, event) => enter(tour, career, event)),
    leave: step((career, event) => leave(tour, career, event)),

    due(career) {
      const { due } = career.world;
      const setup = career.match?.snapshot.setup ?? setupFor(career, career.options.size);
      if (due === null || setup === null) return null;
      const event = planOf(due.event);
      const round = event.rounds[due.round];
      if (round === undefined) return null;
      const opponent = personOf(career.world, due.opponent);
      const meeting = career.meetings.find((m) => m.person === due.opponent) ?? null;
      return { event, round, opponent, meeting, setup };
    },
    takeOn: step((career, mode, size = career.options.size) => takeOn(tour, career, mode, size)),
    keepMatch: step((career, snapshot) => keepMatch(tour, career, snapshot)),
    giveUp: step((career) => giveUp(tour, career)),

    startDrill: step((career, slot, partner) => startDrill(tour, career, slot, partner)),
    drillPartners: partnersFor,
    keepDrill: step(keepDrill),
    finishDrill: step(finishDrill),

    read: step((career, id) => {
      const message = messageOf(career, id);
      return message.read ? career : withMessage(career, { ...message, read: true });
    }),
    answer: step((career, id, choice) => {
      const message = messageOf(career, id);
      if (message.answer !== null) throw new CareerError("this has been answered");
      if (!choicesOf(career, message.cause).some((c) => c.id === choice)) {
        throw new CareerError(`"${choice}" is no answer to this`);
      }
      const next = withMessage(career, { ...message, read: true, answer: choice });
      return follow(tour, next, message.cause, choice);
    }),
    viewMessage,

    previewPurchase: (career, purchase) => previewOf(career, purchase, placeOf(tour, career.world)),
    buy: step((career, purchase) => {
      notInMatch(career);
      const { ok, why, price } = previewOf(career, purchase, placeOf(tour, career.world));
      if (!ok) throw new CareerError(`this can't be had: ${why}`);
      const paid = price === 0 ? career : pay(career, kindOf(purchase), price);
      return { ...paid, belongings: withPurchase(paid.belongings, purchase) };
    }),
    shop: stock,
    setOptions: step((career, options) => {
      notInMatch(career);
      const changed = { ...career.options, ...options };
      return { ...career, options: allowed(() => readOptions(changed, "options")) };
    }),

    player: playerOf,
    playingAttributes,
    shape: shapeOf,
    strength: strengthNow,
  };
}

/** `change`, with `step` one higher when it changed anything. */
function step<A extends unknown[]>(change: (career: Career, ...args: A) => Career) {
  return (career: Career, ...args: A): Career => {
    const next = change(career, ...args);
    return next === career ? career : { ...next, step: career.step + 1 };
  };
}

function waiting(career: Career): Waiting {
  if (career.world.due !== null) return { kind: "match", atBoard: career.match !== null };
  if (career.drill !== null) return { kind: "drill" };
  const message = openQuestion(career);
  return message === null ? { kind: "week" } : { kind: "message", message };
}

function notInMatch({ match }: Career): void {
  if (match !== null) throw new CareerError("not in the middle of a match");
}

type PlanChange = Parameters<CareerApi["setPlan"]>[1];

function changePlan(tour: TourApi, career: Career, change: PlanChange): Career {
  const { stage } = career.week;
  if (change.thisWeek !== undefined && stage !== "plan") {
    throw new CareerError("this week is being played already");
  }
  if (career.drill !== null) throw new CareerError("there is a drill at the board");
  const plan = allowed(() => readPlan({ ...career.plan, ...change }, "plan"));
  const next = { ...career, plan };
  return change.enter !== undefined && stage === "plan" ? enterPlanned(tour, next) : next;
}

/** Exactly what one more slot with this activity would change now. */
function previewSlot(career: Career, activity: Activity): SlotPreview {
  const works = activity.do === "work";
  const ok = !works || career.belongings.job;
  // Without a job a day at work is a day off.
  const after = doSlot(career, 0, ok ? activity : { do: "rest" });
  return {
    gains: after.week.done.at(-1)?.gains ?? {},
    freshness: round1(after.freshness - career.freshness),
    form: round2(after.form - career.form),
    money: works && ok ? DAY_WAGE : 0,
    ok,
  };
}

/** What `read` gives. What a save couldn't hold can't be done either, so it is a `CareerError`. */
function allowed<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof RangeError) throw new CareerError(error.message);
    throw error;
  }
}

// --- Drills -----------------------------------------------------------------------------------------

function startDrill(tour: TourApi, career: Career, slot: number, who?: PersonId): Career {
  const { week, world, drill } = career;
  if (week.stage !== "plan" || drill !== null || world.due !== null) {
    throw new CareerError("no drill can start now");
  }
  const planned = weekSlots(tour, career)[slot];
  if (planned?.kind !== "activity" || planned.done !== null || planned.activity.do !== "train") {
    throw new CareerError(`slot ${slot} has no training left`);
  }
  const seed = drillSeed(world, slot);
  const { drill: kind } = planned.activity;
  const partners = kind === "practice-match" ? partnersFor(career) : [];
  const partner = partners.find((p) =>
    who === undefined ? p.kind === "even" : p.person.id === who,
  );
  if (who !== undefined && partner === undefined) {
    throw new CareerError(`person ${who} isn't there to practise with`);
  }
  const { drill: at, rng } = openDrill({
    kind,
    seed,
    attributes: playingAttributes(career),
    shape: shapeOf(career),
    ...(partner === undefined ? {} : { partner: partnerAtBoard(partner.person) }),
  });
  return { ...career, drill: { slot, drill: kind, seed, ...snapshotDrill(at, rng) } };
}

function keepDrill(career: Career, { notes, board }: DrillKept): Career {
  const { drill } = career;
  if (drill === null) throw new CareerError("no drill is at the board");
  const kept = { ...drill, notes: allowed(() => readNotes(notes, "notes")), board };
  allowed(() => restoreDrill(kept));
  if (!goesOn(drill, kept, drill.drill)) throw new CareerError("this isn't the drill at the board");
  return { ...career, drill: kept };
}

function finishDrill(career: Career, handedIn: DrillResult | null): Career {
  const { drill: at, world } = career;
  if (at === null) throw new CareerError("no drill is at the board");
  const result = handedIn && allowed(() => readDrillResult(handedIn, "result"));
  const { drill, slot } = at;
  const factor = drillFactor(result?.quality ?? 0);
  const done = doSlot({ ...career, drill: null }, slot, { do: "train", drill }, factor);
  const best = career.bests.drills.find((b) => b.drill === drill);
  if (result === null || (best !== undefined && !beats(drill, result.score, best.score))) {
    return done;
  }
  const { season, week } = world;
  const drills = [
    ...career.bests.drills.filter((b) => b !== best),
    { drill, score: result.score, season, week },
  ];
  return { ...done, bests: { ...done.bests, drills } };
}

/** Fewer darts are better round the clock, more of everything else. */
export function beats(drill: DrillKind, score: number, best: number): boolean {
  return drill === "clock" ? score < best : score > best;
}

// --- Messages ---------------------------------------------------------------------------------------

function messageOf({ messages }: Career, id: number): Message {
  const found = messages.find((m) => m.id === id);
  if (found === undefined) throw new CareerError(`there is no message ${id}`);
  return found;
}

function withMessage(career: Career, message: Message): Career {
  return { ...career, messages: career.messages.map((m) => (m.id === message.id ? message : m)) };
}

/** What an answer sets off. */
function follow(tour: TourApi, career: Career, cause: MessageCause, choice: string): Career {
  const { plan } = career;
  switch (cause.type) {
    case "invitation":
      return choice === "go" ? accept(tour, career, cause.event) : career;
    case "school":
      return choice === "go" && previewEvent(tour, career, cause.event).ok
        ? enter(tour, career, cause.event)
        : career;
    case "sponsor-offer":
      return choice === "sign"
        ? { ...career, contracts: [...career.contracts, cause.offer] }
        : career;
    case "card-won":
      return choice === "tour"
        ? changePlan(tour, career, { enter: [...new Set([...plan.enter, ...TOUR_KINDS])] })
        : career;
    case "job":
      return choice === "leave" ? withoutJob(career) : career;
    case "short-of-money":
    case "in-debt":
      if (choice === "work") return withWorkDay(career);
      if (choice === "job") {
        const back = { ...career, belongings: { ...career.belongings, job: true } };
        return plan.standing.some((a) => a.do === "work") ? back : withWorkDay(back);
      }
      return career;
    default:
      return career;
  }
}

/** With one more day at work in every week: a day of training goes, or of rest where there is one left. */
function withWorkDay(career: Career): Career {
  const { standing } = career.plan;
  const days = (what: Activity["do"]): readonly number[] =>
    standing.flatMap((a, i) => (a.do === what ? [i] : []));
  const [trains, rests] = [days("train"), days("rest")];
  const slot = (trains.length > 1 ? trains : rests).at(-1) ?? trains.at(-1);
  const changed = standing.map((a, i): Activity => (i === slot ? { do: "work" } : a));
  return { ...career, plan: { ...career.plan, standing: changed } };
}

/** Without the job. The days it took go to training and rest by turns. */
function withoutJob(career: Career): Career {
  let freed = 0;
  const standing = career.plan.standing.map((a): Activity => {
    if (a.do !== "work") return a;
    return freed++ % 2 === 0 ? { do: "train", drill: "practice-match" } : { do: "rest" };
  });
  const { belongings, plan } = career;
  return { ...career, belongings: { ...belongings, job: false }, plan: { ...plan, standing } };
}

// --- The beginning ----------------------------------------------------------------------------------

function create(tour: TourApi, player: NewCareer): Career {
  const { seed, country, age } = player;
  const look = allowed(() => readLook(player.look, "look"));
  const options = allowed(() => readOptions(player.options, "options"));
  const [first, last, nickname] = [player.first, player.last, player.nickname].map((t) => t.trim());
  if (!Number.isInteger(age) || age < 16 || age > 40) {
    throw new CareerError(`a career can't start at ${age}`);
  }
  if (!first || !last || nickname === undefined) throw new CareerError("a player needs a name");
  const { average, finishing, nerve } = strengthOf(STARTING_ATTRIBUTES, [], options.difficulty);
  const world = allowed(() =>
    tour.addPlayer(tour.createWorld(seed), {
      first,
      last,
      nickname,
      country,
      age,
      average: round2(average),
      finishing: round3(finishing),
      nerve,
    }),
  );
  const opened = { attributes: STARTING_ATTRIBUTES, freshness: 100, form: 0 };
  const start: Career = {
    version: CAREER_VERSION,
    step: 0,
    world,
    look,
    ...opened,
    options,
    money: { ...NO_MONEY, account: FIRST_MONEY },
    plan: { standing: FIRST_PLAN, thisWeek: null, enter: ["pub", "open"] },
    declined: [],
    week: { stage: "plan", done: [], booked: [], opened },
    lastWeek: null,
    belongings: FIRST_BELONGINGS,
    contracts: [],
    playedLegs: [],
    match: null,
    drill: null,
    messages: [],
    nextMessage: 1,
    matches: [],
    events: [],
    meetings: [],
    bests: {
      highestFinish: null,
      bestLeg: null,
      bestAverage: null,
      most180s: null,
      place: null,
      drills: [],
    },
    season: EMPTY_SEASON,
    history: [],
  };
  return enterPlanned(tour, tell(start, { type: "welcome" }));
}
