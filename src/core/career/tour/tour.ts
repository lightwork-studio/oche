import { defended, ranking } from "../ranking/ranking";
import type { TourApi } from "./api";
import { calendar } from "./calendar";
import { checkEntry, enterEvent, leaveEvent } from "./entries";
import { playOn, playWeek, simulateDue, takeResult } from "./play";
import { addPlayer, changePlayer, createWorld } from "../world/create";
import { personOf } from "../world/find";
import { packWorld, readWorld } from "../world/save";

/** The tour as it is: everything the career asks of it (`api.ts`), in one place. */
export const TOUR: TourApi = {
  createWorld,
  addPlayer,
  changePlayer,
  calendar,
  checkEntry,
  enterEvent,
  leaveEvent,
  playOn,
  takeResult,
  simulateDue,
  playWeek,
  drawOf: (world, event) => [...world.running, ...world.draws].find((d) => d.id === event) ?? null,
  personOf,
  ranking,
  defended,
  packWorld,
  readWorld,
};
