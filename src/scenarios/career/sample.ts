import { CAREER, TOUR } from "../../core/career/game";
import { decodeCareer } from "../../core/career/save/save";
import type { Career, MessageCause } from "../../core/career/types";
import type { CareerSource } from "../../ui/career/source";
import { playOn } from "./play-on";
import pub from "./saved/pub.txt?raw";
import tour from "./saved/tour.txt?raw";

/**
 * Careers for the test scenarios: real ones, played by `make.ts` and saved, at the moments the screens are
 * looked at. All of it goes through the career's own functions, so the screens can be played on from there.
 */
export type SampleName =
  /** Third season, with a card, before a week with two Floor Events. */
  | "tour"
  /** The same week, with a match due. */
  | "match"
  /** Right after that match. */
  | "result"
  /** After the week, with its events over. */
  | "after"
  /** The first weeks, in the pub and without a card. */
  | "pub"
  /** The last match before the pub league's break is due, and nothing is entered after it. */
  | "last-night"
  /** The break has begun. */
  | "break"
  /** The same with a debt, about which the player has been told and has an answer: nothing pays for an open. */
  | "broke"
  /** The landlord asks whether to enter the opens. */
  | "opens"
  /** A sponsor waits for an answer. */
  | "asks"
  /** The tour does, with a card that was just won. */
  | "card"
  /** Nothing in the bank, and something owed to it. */
  | "owing"
  /** A match due, with everybody under the longest name somebody can have, and the longest title won. */
  | "names";

export function sampleSource(name: SampleName): CareerSource {
  return { career: sampleCareer(name), api: CAREER, tour: TOUR };
}

export function sampleCareer(name: SampleName): Career {
  switch (name) {
    case "pub":
      return decodeCareer(pub);
    case "tour":
      return decodeCareer(tour);
    case "match":
      return CAREER.goOn(sampleCareer("tour"));
    case "result":
      return CAREER.takeOn(sampleCareer("match"), "simulate");
    case "after": {
      let career = sampleCareer("match");
      const { week } = career.world;
      while (career.world.week === week) {
        career =
          career.world.due === null ? CAREER.goOn(career) : CAREER.takeOn(career, "simulate");
      }
      return career;
    }
    case "last-night":
      return aroundTheBreak()[0];
    case "break":
      return aroundTheBreak()[1];
    case "broke": {
      const career = sampleCareer("break");
      const money = { ...career.money, account: 0, debt: 60 };
      const told = withQuestion({ ...career, money }, { type: "in-debt", debt: 60 });
      return CAREER.answer(told, career.nextMessage, "work");
    }
    case "opens": {
      const career = sampleCareer("pub");
      const event = CAREER.openTip(career)?.event.plan.id;
      if (event === undefined) throw new Error("there is no open to ask about");
      return withQuestion(career, { type: "opens-ready", event });
    }
    case "asks":
      return withOffer(sampleCareer("tour"));
    case "card": {
      const career = sampleCareer("tour");
      return withQuestion(career, { type: "card-won", until: career.world.season + 1 });
    }
    case "owing": {
      const career = sampleCareer("tour");
      return { ...career, money: { ...career.money, account: 0, debt: 140 } };
    }
    case "names": {
      const event = `${sampleCareer("tour").world.season}:thursday-final`;
      const career = withQuestion(sampleCareer("match"), { type: "title", event });
      const people = career.world.people.map((p) => ({ ...p, last: "Montgomery-Wim" }));
      return { ...career, world: { ...career.world, people } };
    }
  }
}

/** The last match before the pub league's break, and the first week of it, for somebody who only plays there. */
function aroundTheBreak(): readonly [before: Career, rests: Career] {
  const source = sampleSource("pub");
  const { plan } = source.career;
  let before: Career = { ...source.career, plan: { ...plan, enter: ["pub"] } };
  for (const career of playOn({ ...source, career: before }, 20)) {
    if (CAREER.waiting(career).kind === "week" && CAREER.openTip(career)?.asks) {
      return [before, career];
    }
    if (CAREER.waiting(career).kind === "match") before = career;
  }
  throw new Error("the pub league has no break with an open in it");
}

/** With an offer in the post that wants an answer, whatever else is there. */
function withOffer(career: Career): Career {
  const offer = {
    id: 9000,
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
  return withQuestion(career, { type: "sponsor-offer", offer });
}

function withQuestion(career: Career, cause: MessageCause): Career {
  const { season, week } = career.world;
  const id = career.nextMessage;
  return {
    ...career,
    nextMessage: id + 1,
    messages: [...career.messages, { id, season, week, cause, read: false, answer: null }],
  };
}
