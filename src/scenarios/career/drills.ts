import { countOf, restoreDrill, snapshotDrill, stepDrill } from "../../core/career/drills/drill";
import { CAREER } from "../../core/career/game";
import { evenAttributes } from "../../core/career/player/attributes";
import { STEP_MS, steady } from "../../core/career/testing/drilling";
import { type Career, DRILLS, type DrillKind } from "../../core/career/types";
import { memorySaveStorage } from "../../platform/save-slot";
import { pageStorage } from "../../platform/storage";
import type { SceneFactory } from "../../render/view";
import { createSavedCareer } from "../../ui/career/saved-career";
import { sampleCareer } from "./sample";

/** A career in the plan of its week, with `drill` in the first slot. The seed deals its chance. */
export function withDrill(drill: DrillKind, seed: string): Career {
  const sample = sampleCareer("tour");
  // Somebody with something left to learn from every drill.
  const attributes = evenAttributes(80);
  const career = { ...sample, attributes, world: { ...sample.world, seed, entries: [] } };
  const free = CAREER.setPlan(career, { enter: [], thisWeek: null });
  return CAREER.setSlot(free, 0, { do: "train", drill }, "week");
}

/** The office with a drill in the week, kept in the page's own storage, so it goes on after a reload. */
export function practice(): SceneFactory {
  return (ctx) =>
    createSavedCareer(pageStorage(window).saves, { begin: () => withDrill("clock", ctx.seed) })(
      ctx,
    );
}

/** How far into each drill the scenario begins, in steps of the game. */
const INTO: Readonly<Record<DrillKind, number>> = {
  clock: 420,
  "hundred-at-twenty": 420,
  "doubles-ladder": 420,
  "one-two-one": 150,
  pressure: 420,
  "long-breath": 700,
  "practice-match": 700,
};

/** A drill at the board, a few darts in. The seed is the drill's name. */
export function drillAt(): SceneFactory {
  return (ctx) => {
    const kind = DRILLS.find((d) => ctx.seed.startsWith(d)) ?? "clock";
    return createSavedCareer(memorySaveStorage(), {
      atBoard: true,
      begin: () => {
        const career = withDrill(kind, ctx.seed);
        // Somebody whose heart can be seen.
        const attributes = { ...career.attributes, nerve: 25 };
        const player = kind === "pressure" ? { ...career, attributes } : career;
        return goneOn(CAREER.startDrill(player, 0), INTO[kind]);
      },
    })(ctx);
  };
}

/** The drill at the board after `steps`, thrown with a steady hand that takes a moment for each dart. */
export function goneOn(career: Career, steps: number): Career {
  if (career.drill === null) throw new Error("no drill is at the board");
  let { drill } = restoreDrill(career.drill);
  const { rng } = restoreDrill(career.drill);
  for (let i = 0; i < steps && !countOf(drill).over; i++) {
    const hands = { ...steady(drill), throw: i % 45 === 0, swayLeft: 0.6 };
    ({ drill } = stepDrill(drill, hands, STEP_MS, rng));
  }
  return CAREER.keepDrill(career, snapshotDrill(drill, rng));
}
