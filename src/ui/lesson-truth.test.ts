import { describe, expect, it } from "vitest";
import { ANSWER, HAZARD, HELP } from "../core/lesson/lesson";
import { currentLeg } from "../core/match/match";
import { hazardLevel, summarizePlay } from "../core/play/play";
import { PAD } from "../platform/bindings";
import type { Scheme } from "../platform/controls";
import { DEAD_ZONE, type PadState } from "../platform/gamepad";
import { fakeMouse, pushPath } from "../testing/fake-mouse";
import {
  type Hands,
  type NewcomerOptions,
  playNewcomer,
  type Told,
  type Wants,
} from "../testing/lesson-newcomer";
import { doingOf } from "./controls-model";
import { withControls } from "./lesson-model";

/**
 * Every line of the lesson, as the real lesson says it, against how the leg stands at that moment. The
 * made-up states of `lesson-model.test.ts` show what a line reads like, but not whether it can come up, or
 * what is on the board when it does.
 */

const visitDarts = ({ lesson }: Told) => lesson.state.darts;
const stuck = (t: Told) => visitDarts(t).filter((d) => d.stuck);
const over = ({ phase }: Told): boolean => phase === "visit-over";
const lastOutcome = (t: Told) => visitDarts(t).at(-1)?.outcome;
const doubles = Array.from({ length: 20 }, (_, i) => (i + 1) * 2);
const said = (t: Told, pattern: RegExp): number => Number(pattern.exec(t.text)?.[1]);

/** What each line claims, by the words it does it with. */
const CLAIMS: readonly (readonly [RegExp, (told: Told) => boolean])[] = [
  [/rests on the 20, at the top|That's the one/, (t) => t.step === "aim"],
  [/^\{throw\} to throw|^Not the 20, and nobody/, (t) => t.step === "throw"],
  [/^In the 20\.|^Timed like/, (t) => t.done && visitDarts(t).at(-1)?.hit.segment === 20],
  [/ring drifts with them/, (t) => t.step === "sway"],
  [/^Missed, no harm|^Not the 20 /, (t) => stuck(t).at(-1)?.hit.segment !== 20],
  [/steadier/, ({ lesson: { view } }) => view.tries > 0 && view.tries < HELP.length],
  [/^\{breathe\} to steady|^That one left without|^Good\. In a leg/, (t) => t.step === "breath"],
  [/counts down to exactly 0\. Three darts/, (t) => t.step === "visit" && t.model.timer !== null],
  [
    /scored, \d+ to go/,
    (t) =>
      said(t, /^(\d+) scored/) === visitDarts(t).reduce((sum, d) => sum + (d.points ?? 0), 0) &&
      said(t, /, (\d+) to go/) === t.left,
  ],
  [/^Treble: /, (t) => t.step === "treble"],
  [/^A treble:/, (t) => visitDarts(t).some((d) => d.hit.ring === "treble")],
  [/^Thin, isn't it/, (t) => over(t) && !visitDarts(t).some((d) => d.hit.ring === "treble")],
  [/^Out of time/, (t) => over(t) && visitDarts(t).at(-1)?.timedOut === true],
  [/^Only \d+ left/, (t) => said(t, /(\d+)/) === t.left && t.left < 20 && t.dartsLeft > 0],
  [/^Bust, so you are back on 12/, (t) => lastOutcome(t) === "bust" && t.left === 12],
  [/^Nothing left, on a double/, (t) => over(t) && t.left === 0],
  [/^No bust: you still have/, (t) => over(t) && said(t, /(\d+)/) === t.left && t.left > 1],
  [/^Not a bust yet\. You have 12/, (t) => t.left === 12 && !over(t)],
  [/You have 40 left/, (t) => t.left === 40 && t.dartsLeft > 0 && !over(t)],
  [/^\d+ left now, so the double/, (t) => said(t, /double (\d+)/) * 2 === t.left && !over(t)],
  [/^\d+ left/, (t) => said(t, /^(\d+)/) === t.left && t.dartsLeft > 0 && !over(t)],
  [
    /no double is worth that\. The way out is chalked/,
    (t) => !doubles.includes(t.left) && (t.model.checkout?.length ?? 0) > 1,
  ],
  [/one dart won't end it/, (t) => t.dartsLeft === 1 && !doubles.includes(t.left)],
  [/^Bust, so it is 40 again/, (t) => t.left === 40 && t.lesson.view.trouble === "bust"],
  [/^Back on 40/, (t) => t.left === 40 && !over(t) && t.lesson.view.trouble === "missed"],
  [/^No double this time/, (t) => over(t) && t.left > 0 && lastOutcome(t) !== "bust"],
  [/^Leg won/, (t) => t.left === 0 && over(t)],
  // They came from 40, where the bull would have bust.
  [/\bbull\b/, (t) => /With 50 left, the bull/.test(t.text)],
  [
    /a win pays best/,
    (t) => currentLeg(t.lesson.state.match).scores[0] === 0 && t.model.economy !== null,
  ],
  [
    /Sea Legs will come in handy/,
    (t) => t.lesson.shop?.offers.some((o) => o?.id === ANSWER && o.blocked === null) === true,
  ],
  [/Buy something that sounds useful/, (t) => canBuy(t) && !answerOffered(t)],
  [/buys nothing here/, (t) => !canBuy(t)],
  [/^Yours until/, (t) => (t.lesson.shop?.owned.length ?? 0) > 0],
  [
    /It is announced on the right, and builds up/,
    (t) => level(t) === 0 && t.lesson.config.hazards?.length === 1,
  ],
  [/^Here it comes/, (t) => over(t) && level(t) === 0],
  [/the board turns/, (t) => spin(t) > 0],
  [/your Sea Legs slow it down/, (t) => t.lesson.view.answered],
  [/the shop sells things that slow/, (t) => !t.lesson.view.answered],
  [/it keeps moving\. Aim a little ahead of it, clockwise/, (t) => spin(t) > 0],
  [/^There\. It takes more/, (t) => t.step === "turning" && t.done],
];

const canBuy = ({ lesson: { shop } }: Told): boolean =>
  [...(shop?.offers ?? []), ...(shop?.staples ?? [])].some((o) => o?.blocked === null);
const answerOffered = ({ lesson: { shop } }: Told): boolean =>
  shop?.offers.some((o) => o?.id === ANSWER && o.blocked === null) === true;
const level = ({ lesson }: Told): number => hazardLevel(lesson.state.inForce[HAZARD]);
const spin = ({ lesson }: Told): number =>
  summarizePlay(lesson.state, lesson.config).conditions.spinDegPerS;

/** The lines that say something untrue, or that nothing here knows how to check. */
function untrue(told: Told): string[] {
  const claims = CLAIMS.filter(([words]) => words.test(told.text));
  const wrong = claims.filter(([, holds]) => !holds(told)).map(([words]) => `${words}`);
  if (claims.length === 0) wrong.push("nothing to check it by");
  const { step, text, left, dartsLeft, phase } = told;
  return wrong.map((w) => `${step}, ${left} left, ${dartsLeft} in hand, ${phase}: "${text}" ${w}`);
}

/** Plays the lesson and gives what was said, with what of it was untrue. */
function listen(seed: string, options: NewcomerOptions = {}) {
  const heard: Told[] = [];
  const wrong: string[] = [];
  const { ms } = playNewcomer(
    seed,
    (told) => {
      heard.push(told);
      wrong.push(...untrue(told));
    },
    options,
  );
  return { ms, wrong, texts: [...new Set(heard.map((t) => t.text))] };
}

describe("the lesson, played by somebody who goes by its lines", { timeout: 120_000 }, () => {
  it("never says anything untrue, however clumsy they are", () => {
    const lessons = Array.from({ length: 32 }, (_, i) =>
      listen(`newcomer-${i}`, { clumsy: (i % 4) * 0.25 }),
    );
    expect(lessons.flatMap((l) => l.wrong)).toEqual([]);
    expect(new Set(lessons.flatMap((l) => l.texts)).size).toBeGreaterThan(50);
  });

  it("tells a visit that didn't bust how it stands, also one that would have won", () => {
    const { wrong, texts } = listen("no bust", {
      instead: { bust: ["D6", "S1", "S1", "S1", "S1", "S20"] },
    });
    expect(wrong).toEqual([]);
    expect(texts).toContainEqual(expect.stringMatching(/^Nothing left, on a double: that wins/));
    expect(texts).toContainEqual(expect.stringMatching(/^No bust: you still have \d+ left/));
    expect(texts).toContainEqual(expect.stringMatching(/^Not a bust yet/));
  });

  it("says so where they bought nothing against the hazard", () => {
    const { wrong, texts } = listen("empty hands", { shop: () => {} });
    expect(wrong).toEqual([]);
    expect(texts).toContainEqual(expect.stringMatching(/and the shop sells things that slow it/));
  });

  it("takes them no longer than the title promises", () => {
    // With the reading, the aiming and all the waits, over every step.
    for (let i = 0; i < 8; i++) {
      expect(listen(`on time ${i}`, { clumsy: i % 2 === 0 ? 0 : 0.2 }).ms).toBeLessThan(180_000);
    }
  });
});

const SCREEN = { width: 1920, height: 1080, lockAfterMs: 15 };
const DPI = 1600;
const PUSH_CM = 3.5;

/** Hands on a mouse, a keyboard and a gamepad, behind the game's own controls. */
function handsOn(device: "mouse" | "gamepad", scheme: Scheme): Hands {
  const axes = [0, 0, 0, 0];
  const values = Array.from({ length: 17 }, () => 0);
  const pad: PadState = {
    id: "Test Pad",
    index: 0,
    connected: true,
    axes,
    get buttons() {
      return values.map((value) => ({ value, pressed: value > 0 }));
    },
  };
  const mouse = fakeMouse(SCREEN, scheme, device === "gamepad" ? pad : null);
  const { controls, pointer } = mouse;
  let from = { x: 0, y: 0 };
  let held = false;
  /** Where the right stick goes next, for a push that is on its way. */
  let push: number[] = [];

  const byMouse = ({ aim, breathe, throw: throws }: Wants): void => {
    mouse.aimAt(aim.x, aim.y);
    if (breathe !== held) {
      held = breathe;
      const type = breathe ? "keydown" : "keyup";
      mouse.win.dispatchEvent(Object.assign(new Event(type), { code: "Space" }));
    }
    if (!throws) return;
    if (scheme === "flick") pointer.push(pushPath({ ms: 130, cm: PUSH_CM }, DPI));
    else {
      pointer.down();
      pointer.up();
    }
  };
  const byPad = ({ aim, breathe, throw: throws }: Wants): void => {
    const [dx, dy] = [aim.x - from.x, aim.y - from.y];
    const far = Math.hypot(dx, dy);
    const out = far < 0.5 ? 0 : DEAD_ZONE + (1 - DEAD_ZONE) * Math.min(1, Math.max(0.1, far / 7));
    axes[0] = far === 0 ? 0 : (dx / far) * out;
    axes[1] = far === 0 ? 0 : (-dy / far) * out;
    values[PAD.leftTrigger] = breathe ? 1 : 0;
    if (scheme === "flick") {
      if (throws && push.length === 0) push = [0, 0.5, 1, 0, 0];
      axes[3] = -(push.shift() ?? 0);
    } else values[PAD.rightTrigger] = throws && values[PAD.rightTrigger] === 0 ? 1 : 0;
  };
  return {
    get view() {
      return controls.view;
    },
    step(wants) {
      if (device === "mouse") byMouse(wants);
      else byPad(wants);
      const hands = mouse.step();
      from = hands.aim ?? from;
      // After a push the hand comes back.
      if (device === "mouse" && scheme === "flick" && hands.throw) {
        pointer.move(0, (PUSH_CM / 2.54) * DPI);
      }
      return hands;
    },
  };
}

describe("the whole lesson with every way to throw", { timeout: 120_000 }, () => {
  it.each([
    ["mouse", "click", "Click", "Hold Space"],
    ["mouse", "flick", "Hold the button, push up and let go", "Hold Space"],
    ["gamepad", "click", "Press RT", "Hold LT"],
    ["gamepad", "flick", "Flick the right stick up", "Hold LT"],
  ] as const)(
    "goes from the first step to the last: %s, %s",
    (device, scheme, throws, breathes) => {
      const hands = handsOn(device, scheme);
      const wrong: string[] = [];
      const read = new Set<string>();
      const { ms, lesson } = playNewcomer(
        `${device} ${scheme}`,
        (told) => {
          wrong.push(...untrue(told));
          read.add(withControls(told.text, doingOf(hands.view)));
        },
        { hands },
      );
      expect(lesson.screen).toBe("end");
      expect(wrong).toEqual([]);
      expect([...read]).toContain(`${throws} to throw. Put one in the 20.`);
      expect([...read]).toContainEqual(
        expect.stringContaining(`${breathes} to steady your breath`),
      );
      expect(ms).toBeLessThan(180_000);
    },
  );
});
