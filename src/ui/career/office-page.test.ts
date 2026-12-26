import { describe, expect, it } from "vitest";
import { sampleSource } from "../../scenarios/career/sample";
import { askOpen } from "./office-page";
import type { Hands, Question } from "./page";

/** What the player is asked before they play on, and what an answer makes of the career. */
function asked(name: "break" | "pub", elsewhere = false) {
  const source = sampleSource(name);
  let { career } = source;
  let question = null as Question | null;
  let playedOn = 0;
  const hands = {
    source: () => ({ ...source, career }),
    change(to) {
      if (!elsewhere) career = to(career);
      return !elsewhere;
    },
    ask(q) {
      question = q;
    },
  } satisfies Partial<Hands>;
  const asks = askOpen(hands as unknown as Hands, () => {
    playedOn++;
  });
  return {
    asks,
    question: () => question,
    answer(id: string) {
      question?.answers.find((a) => a.id === id)?.pick();
      return { career, playedOn, tip: source.api.openTip(career) };
    },
  };
}

describe("the question before playing on through the pub league's break", () => {
  it("is only asked there", () => {
    expect(asked("pub")).toMatchObject({ asks: false });
    expect(asked("pub").question()).toBeNull();
    const { asks, question } = asked("break");
    expect(asks).toBe(true);
    expect(question()?.title).toContain("rests until");
    expect(question()?.text).toContain("You aren't entered for anything before then.");
  });

  it("enters the open it names, or every one from now on, and stays in the week", () => {
    const { event } = sampleSource("break").api.openTip(sampleSource("break").career) ?? {};
    const one = asked("break").answer("enter");
    expect(one.career.world.entries).toEqual([event?.plan.id]);
    const all = asked("break").answer("all");
    expect(all.career.plan.enter).toEqual(["pub", "open"]);
    expect([one.playedOn, all.playedOn]).toEqual([0, 0]);
  });

  it("remembers a no for the break, and plays on", () => {
    const { tip, playedOn } = asked("break").answer("no");
    expect(tip).toMatchObject({ pubRests: true, asks: false });
    expect(playedOn).toBe(1);
  });

  it("doesn't play on with a career that another window has gone on with", () => {
    expect(asked("break", true).answer("no").playedOn).toBe(0);
  });
});
