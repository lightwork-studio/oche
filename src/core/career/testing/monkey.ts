import type { Rng } from "../../rng";
import type { CareerApi } from "../api";
import { restoreMatch } from "../match/save";
import { calendar } from "../tour/calendar";
import type { EventKind } from "../tour/types";
import { type Activity, type Career, DRILLS, SLOTS, TRAINING_SPEEDS } from "../types";
import { drillOn } from "./drilling";

/**
 * A player without a plan: any choice there is, at random. For tests that nothing can go wrong, so it
 * asks first whether something can be done, and catches nothing.
 */
export function monkey(api: CareerApi, career: Career, rng: Rng): Career {
  const waits = api.waiting(career);
  const pick = <T>(all: readonly T[]): T => all[rng.int(0, all.length - 1)] as T;
  if (waits.kind === "match") {
    if (!waits.atBoard) return api.takeOn(career, pick(["play", "join", "simulate"]));
    const snapshot = career.match?.snapshot;
    if (snapshot === undefined) throw new Error("no match is at the board");
    // Restored and kept as it is, then ended.
    restoreMatch(snapshot);
    return rng.next() < 0.3 ? api.keepMatch(career, snapshot) : api.takeOn(career, "simulate");
  }
  const activity = (): Activity =>
    pick<Activity>([{ do: "train", drill: pick(DRILLS) }, { do: "work" }, { do: "rest" }]);
  if (waits.kind === "drill") {
    if (rng.next() < 0.3) return drillOn(api, career, rng.int(1, 600));
    // The rest of the plan can be changed while it waits.
    if (rng.next() < 0.3) {
      const [slot, instead] = [rng.int(0, SLOTS - 1), activity()];
      const { fixed } = api.previewSlot(career, instead, slot);
      return api.setSlot(career, slot, instead, fixed === null ? "week" : "standing");
    }
    return api.finishDrill(
      career,
      rng.next() < 0.2 ? null : { score: rng.int(1, 200), quality: rng.next() },
    );
  }
  if (waits.kind === "message") {
    const { id } = waits.message;
    return api.answer(career, id, pick(api.viewMessage(career, waits.message).choices).id);
  }
  const roll = rng.next();
  if (roll < 0.12) {
    const purchase = pick(api.shop(career));
    return api.previewPurchase(career, purchase).ok ? api.buy(career, purchase) : career;
  }
  if (roll < 0.22) {
    const near = calendar(career.world.season).filter(
      (p) => p.week >= career.world.week && p.week < career.world.week + 6,
    );
    if (near.length === 0) return career;
    const { id } = pick(near);
    return api.previewEvent(career, id).ok ? api.enter(career, id) : career;
  }
  if (roll < 0.26 && career.world.entries.length > 0) {
    const event = pick(career.world.entries);
    return api.previewLeave(career, event).ok ? api.leave(career, event) : career;
  }
  if (roll < 0.3) return api.setOptions(career, { training: pick(TRAINING_SPEEDS) });
  if (roll < 0.33) {
    const kinds: readonly EventKind[] = ["pub", "open", "challenge", "next", "school-first"];
    return api.setPlan(career, { enter: kinds.filter(() => rng.next() < 0.6) });
  }
  if (career.week.stage === "plan") {
    if (roll < 0.45) {
      const [slot, instead] = [rng.int(0, SLOTS - 1), activity()];
      const { fixed } = api.previewSlot(career, instead, slot);
      return fixed === null ? api.setSlot(career, slot, instead, "week") : career;
    }
    if (roll < 0.48) return api.setSlot(career, rng.int(0, SLOTS - 1), activity(), "standing");
    if (roll < 0.6) {
      const free = api
        .weekSlots(career)
        .filter((s) => s.kind === "activity" && s.done === null && s.activity.do === "train");
      if (free.length > 0) return api.startDrill(career, pick(free).slot);
    }
  }
  return api.goOn(career);
}
