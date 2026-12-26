import type { CareerApi } from "./api";
import { careerApi } from "./career";
import { defended, ranking } from "./ranking/ranking";
import type { TourApi } from "./tour/api";
import { calendar } from "./tour/calendar";
import { checkEntry, checkLeave, clearLapsed, enterEvent, leaveEvent } from "./tour/entries";
import { drawOf, playOn, playWeek, simulateDue, takeResult } from "./tour/play";
import { addPlayer, changePlayer, createWorld } from "./world/create";
import { personOf } from "./world/find";
import { packWorld, readWorld } from "./world/save";

/** The tour as the game plays it. */
export const TOUR: TourApi = {
  createWorld,
  addPlayer,
  changePlayer,
  calendar,
  checkEntry,
  enterEvent,
  checkLeave,
  leaveEvent,
  clearLapsed,
  playOn,
  takeResult,
  simulateDue,
  playWeek,
  drawOf,
  personOf,
  ranking,
  defended,
  packWorld,
  readWorld,
};

/** What the screens call. */
export const CAREER: CareerApi = careerApi(TOUR);
