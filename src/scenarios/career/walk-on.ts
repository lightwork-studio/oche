import { CAREER } from "../../core/career/game";
import { planOf } from "../../core/career/tour/calendar";
import { createCareerGame } from "../../render/career-game";
import { ocheScene } from "../../render/throw-scene";
import type { SceneFactory } from "../../render/view";
import { createBoardHud } from "../../ui/career/board-hud";
import { SHIRTS } from "../../ui/career/face";
import { atFloorEvent } from "./board";

/** The events the player can walk on at here, by the seed, each with a walk-on colour to go with it. */
const EVENTS = {
  world: { event: "3:world", walkOn: SHIRTS.brass.colour },
  seaside: { event: "3:seaside", walkOn: SHIRTS.claret.colour },
  tour: { event: "3:open-draw", walkOn: SHIRTS.plum.colour },
  thursday: { event: "3:thursday-01", walkOn: SHIRTS.navy.colour },
} as const;
export const WALK_ONS = Object.keys(EVENTS) as readonly (keyof typeof EVENTS)[];

/**
 * The player walks on to the big stage, and then the match begins. The match is the Floor Event's: only what
 * it is called, and where it is played, are the event's that the seed names.
 */
export function walkOn(): SceneFactory {
  return (ctx) => {
    const { event, walkOn } = EVENTS[WALK_ONS.find((name) => name === ctx.seed) ?? "world"];
    const plan = planOf(event);
    const [first] = plan.rounds;
    const career = CAREER.takeOn(atFloorEvent("walk-on"), "play");
    const game = createCareerGame({
      career: { ...career, look: { ...career.look, walkOn } },
      api: {
        ...CAREER,
        due(from) {
          const due = CAREER.due(from);
          return due === null ? null : { ...due, event: plan, round: first ?? due.round };
        },
      },
      keep: () => ({ note: null }),
      overtaken: () => false,
      unsaved: false,
      prove: () => null,
      pace: () => "normal",
      walksOn: () => !ctx.settings.reducedMotion(),
      onDone() {},
      onLeave() {},
    });
    return ocheScene(ctx, game, { hud: (root, hud) => createBoardHud(root, hud, game) });
  };
}
