import { describe, expect, it } from "vitest";
import { createRng } from "../core/rng";
import { startRunSession } from "../core/run/session";
import { type FakeScreen, fakeMouse, pushPath } from "../testing/fake-mouse";
import { createHand } from "../testing/saves/hand";
import { EASY_LADDER } from "../testing/saves/legs";

/**
 * Whole legs in the same hands, thrown with a click and with a flick. The player looks at the aim and moves
 * the mouse by what it is off, like a real one, so an aim that jumps after a push, or one that can't get
 * somewhere any more, costs them darts. After a push the hand comes back.
 */
const STEP = 1000 / 60;
const LEGS = 12;
/** A quarter of an hour, several times what a leg takes. */
const MOST_FRAMES = 60 * 900;
const DPI = 1600;
const SCREEN = { width: 1920, height: 1080 };

interface Played {
  readonly darts: number;
  /** Points a dart, and how far from the bed's middle a dart lands on average, in millimetres. */
  readonly points: number;
  readonly off: number;
}

function play(screen: FakeScreen, scheme: "click" | "flick"): Played {
  let [darts, points, off] = [0, 0, 0];
  for (let leg = 0; leg < LEGS; leg++) {
    const seed = `flick-leg-${leg}`;
    const session = startRunSession(seed, { ladder: EASY_LADDER }, { tier: "tuesday" });
    const hand = createHand(seed, "plain");
    const wrist = createRng(`${seed}/wrist`);
    const mouse = fakeMouse(screen, scheme);
    for (let frame = 0; !session.between; frame++) {
      if (frame > MOST_FRAMES)
        throw new Error(`leg ${leg} never ends: the darts don't get anywhere`);
      const plan = hand.input(session);
      // Now and then the hand throws past the board, over the edge of the screen. Under it will do.
      const aim = plan.aim !== null && plan.aim.y > 140 ? { x: 0, y: 140 } : plan.aim;
      const wants = { ...plan, aim };
      if (wants.aim !== null) mouse.aimAt(wants.aim.x, wants.aim.y);
      if (wants.throw && scheme === "click") {
        mouse.pointer.down();
        mouse.pointer.up();
      } else if (wants.throw) {
        const push = { ms: wrist.gaussian(130, 30), leanDeg: wrist.gaussian(3, 5), cm: 3.5 };
        mouse.pointer.push(pushPath(push, DPI));
      }
      const hands = mouse.step();
      if (hands.throw && scheme === "flick") mouse.pointer.move(0, (3.5 / 2.54) * DPI);
      const yours = session.state.turn === 0;
      const { events, checkpoint } = session.step({ ...hands, breathe: wants.breathe }, STEP);
      for (const event of events) {
        if (event.type !== "released" || !yours || wants.aim === null) continue;
        const { landing, hit } = event.dart;
        darts++;
        points += hit.score;
        off += Math.hypot(landing.x - wants.aim.x, landing.y - wants.aim.y);
      }
      if (checkpoint) hand.next();
    }
  }
  return { darts, points: points / darts, off: off / darts };
}

describe("a leg thrown with the Flick controls", { timeout: 60_000 }, () => {
  const click = play({ ...SCREEN, lockAfterMs: 15 }, "click");

  it.each([
    ["with the pointer held", 15],
    ["where the browser won't hold it", null],
  ] as const)("lands its darts about as well as one with clicks, %s", (_, lockAfterMs) => {
    const flick = play({ ...SCREEN, lockAfterMs }, "flick");
    expect(click.darts).toBeGreaterThan(150);
    expect(flick.off / click.off).toBeGreaterThan(0.9);
    expect(flick.off / click.off).toBeLessThan(1.1);
    expect(flick.points / click.points).toBeGreaterThan(0.88);
    expect(flick.points / click.points).toBeLessThan(1.12);
  });
});
