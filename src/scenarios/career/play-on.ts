import type { Career } from "../../core/career/types";
import type { CareerSource } from "../../ui/career/source";

/**
 * A career after every step from here on, for as many weeks: each match is simulated, and each question gets
 * the first answer. For tests that look at what a screen says all the way through.
 */
export function* playOn({ career: from, api }: CareerSource, weeks: number): Generator<Career> {
  let career = from;
  let { week } = from.world;
  let gone = 0;
  while (gone < weeks) {
    const waiting = api.waiting(career);
    if (waiting.kind === "match") career = api.takeOn(career, "simulate");
    else if (waiting.kind === "message") {
      const [choice] = api.viewMessage(career, waiting.message).choices;
      career = api.answer(career, waiting.message.id, choice?.id ?? "");
    } else career = api.goOn(career);
    if (career.world.week !== week) gone++;
    week = career.world.week;
    yield career;
  }
}
