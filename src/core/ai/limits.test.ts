import { afterEach, describe, expect, it, vi } from "vitest";
import { createHand } from "../../testing/saves/hand";
import { planOf, runWithLeg } from "../../testing/saves/legs";
import { type BoardGeometry, createBoardGeometry } from "../board/geometry";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { type HitScorer, scoredHit } from "../match/rules";
import { summarizePlay } from "../play/play";
import { resumeRunSession } from "../run/session";
import { CHECKOUT_SCORINGS, checkoutSolver, findCheckout } from "./checkout";
import { bestScoringTarget, chooseAim, RANKING_SIGMAS } from "./opponent";
import * as scatter from "./scatter";

vi.mock("./scatter", { spy: true });
afterEach(() => vi.clearAllMocks());

const BOARD = createBoardGeometry();

/** Every number worth `more` more points: another way of scoring for each `more`. */
const dearer =
  (more: number): HitScorer =>
  (hit) => {
    const scored = scoredHit(hit);
    const score = hit.score === 0 ? 0 : hit.score + more;
    return { ...scored, hit: { ...scored.hit, score } };
  };

/** Asks `board` for as much else as it takes to push out everything that is kept of it. */
function crowd(board: BoardGeometry): void {
  for (let i = 1; i <= CHECKOUT_SCORINGS; i++) checkoutSolver(board, dearer(1000 + i));
  for (let i = 1; i <= RANKING_SIGMAS; i++) bestScoringTarget(board, 200 + i);
}

describe("what the solver and the rivals keep of a board", () => {
  it("is no more than so many ways of scoring, however many a board is asked for", () => {
    const asked = Array.from({ length: 5 * CHECKOUT_SCORINGS }, (_, i) => i + 1);
    const solvers = asked.map((more) => checkoutSolver(BOARD, dearer(more)));
    // The last ones first, so that asking again doesn't push out what is still to be asked for.
    const kept = asked.filter(
      (_, i) => checkoutSolver(BOARD, dearer(asked.length - i)) === solvers[asked.length - i - 1],
    );
    expect(kept).toHaveLength(CHECKOUT_SCORINGS);
  });

  it("holds on to a way of scoring in use, whichever way it is asked for", () => {
    const inUse = dearer(501);
    const solver = checkoutSolver(BOARD, inUse);
    for (let i = 0; i < 3 * CHECKOUT_SCORINGS; i++) {
      checkoutSolver(BOARD, dearer(600 + i));
      expect(checkoutSolver(BOARD, inUse)).toBe(solver);
    }
    expect(checkoutSolver(BOARD, dearer(501))).toBe(solver);
  });

  it("is no more than so many rivals' rankings", () => {
    const { expectedScore } = vi.mocked(scatter);
    /** The beds that are weighed up to answer for `sigma`. */
    const work = (sigma: number): number => {
      expectedScore.mockClear();
      bestScoringTarget(BOARD, sigma);
      return expectedScore.mock.calls.length;
    };
    expect(work(31.5)).toBe(20);
    expect(work(31.5)).toBe(0);
    for (let i = 1; i < RANKING_SIGMAS; i++) work(31.5 + i / 100);
    expect(work(31.5)).toBe(0);
    for (let i = 1; i <= RANKING_SIGMAS; i++) work(32.5 + i / 100);
    expect(work(31.5)).toBe(20);
  });

  it("is no more than so many rivals' rankings where a rule changes what beds are worth", () => {
    let scored = 0;
    const plain = dearer(3);
    const counting: HitScorer = (hit) => {
      scored++;
      return plain(hit);
    };
    const solver = checkoutSolver(BOARD, counting);
    /** The beds that are scored to choose a dart for `scoring`. */
    const work = (scoring: number): number => {
      scored = 0;
      chooseAim(400, 3, BOARD, { scoring, finishing: 20 }, counting);
      return scored;
    };
    expect(work(33.5)).toBeGreaterThan(20);
    expect(work(33.5)).toBe(0);
    for (let i = 1; i <= RANKING_SIGMAS; i++) work(33.5 + i / 100);
    expect(checkoutSolver(BOARD, counting)).toBe(solver);
    expect(work(33.5)).toBeGreaterThan(20);
  });
});

/**
 * Legs whose scoring changes from dart to dart: by what is left, by what was hit before, and by a boss's rule.
 * The second goes through more ways of scoring than are kept.
 */
const LEGS = {
  "a treble that counts more far from home": [
    ["upgrade", "down-the-stairs@3"],
    ["upgrade", "last-word@3"],
    ["twist", "eye-opener"],
    ["quirk", "closer"],
  ],
  "numbers that are shut one by one": [
    ["upgrade", "round-figures@1"],
    ["upgrade", "tip-jar@1"],
    ["twist", "eye-opener"],
    ["quirk", "shuts-number"],
  ],
  "a new board every visit": [
    ["upgrade", "cannonballs@3"],
    ["hazard", "shuffled-numbers"],
    ["hazard", "shrinking-bull"],
    ["twist", "topsy-turvy"],
  ],
} as const;

describe("a leg goes the same way whatever is kept", () => {
  for (const [name, picks] of Object.entries(LEGS)) {
    it(`${name}: the routes on show and everybody's darts`, { timeout: 60_000 }, () => {
      /** All that happens in the leg and is shown of it. With `crowded`, nothing kept lasts a dart. */
      const played = (crowded: boolean): string[] => {
        const seed = `limits/${name}`;
        const session = resumeRunSession(
          { run: runWithLeg(seed, planOf(picks)), leg: null },
          { ladder: PLACEHOLDER_LADDER },
        );
        const hand = createHand(seed, "plain");
        const seen: string[] = [];
        for (let steps = 0; !session.between; steps++) {
          if (steps === 100_000) throw new Error("the leg never ends");
          const { events, checkpoint } = session.step(hand.input(session), 1000 / 60);
          if (events.length > 0 || steps === 0) {
            if (crowded) for (const { geometry } of session.state.boards) crowd(geometry);
            const { checkout, scores } = summarizePlay(session.state, session.config);
            seen.push(JSON.stringify([events, scores, checkout]));
          }
          if (checkpoint) hand.next();
        }
        return seen;
      };
      const roomy = played(false);
      expect(roomy.length).toBeGreaterThan(30);
      expect(roomy.some((line) => line.includes('"label"'))).toBe(true);
      expect(played(true)).toEqual(roomy);
    });
  }
});

it("answers the same for a way of scoring that was let go of", () => {
  const routes = () =>
    [170, 121, 98, 40].map((left) => findCheckout(left, 3, BOARD, dearer(2))?.darts.map(String));
  const before = routes();
  crowd(BOARD);
  expect(routes()).toEqual(before);
});
