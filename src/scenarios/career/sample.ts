import { CAREER, TOUR } from "../../core/career/game";
import { decodeCareer } from "../../core/career/save/save";
import type { Career } from "../../core/career/types";
import type { CareerSource } from "../../ui/career/source";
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
  /** A sponsor waits for an answer. */
  | "asks";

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
    case "asks":
      return withOffer(sampleCareer("tour"));
  }
}

/** With an offer in the post that wants an answer, whatever else is there. */
function withOffer(career: Career): Career {
  const { season, week } = career.world;
  const id = career.nextMessage;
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
  return {
    ...career,
    nextMessage: id + 1,
    messages: [
      ...career.messages,
      { id, season, week, cause: { type: "sponsor-offer", offer }, read: false, answer: null },
    ],
  };
}
