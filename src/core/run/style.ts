import { GEAR_LIMITS, type Gear, hasStyle, PLAIN_GEAR } from "../content/styles";
import { ringScale, swayScale } from "../content/upgrade-factories";
import type { Effect } from "../effects/effect";
import { DataError, readNumber, readObject, readString } from "../plain";

/**
 * What a run makes of the style it was started with (`content/styles.ts`). The run holds the style's
 * ID and a copy of its numbers (`RunState.gear`), and everything here goes by the copy: a balance pass
 * changes no run in play, and later progression can raise a run's numbers without touching a style.
 *
 * - The darts a visit, the sway and the rings are effects of the run's own (`gearEffects`), active in
 *   every leg.
 * - The slots are what the shop goes by (`shop.ts`).
 * - The hazards' share is the strength a leg's hazards are built with (`legEffects`).
 */

/** The effects of `gear`. Plain gear has none, so such a run plays as if there were no styles. */
export function gearEffects(gear: Gear): Effect[] {
  // Slotless: they follow from the gear in the run, so they keep no state and no save names them.
  // They aren't `owned`: a style isn't an upgrade, so the base pay is what the style pays alone.
  const effects: Effect[] = [];
  const { darts, sway, treble, double, outerBull, bull } = gear;
  if (darts !== PLAIN_GEAR.darts) {
    effects.push({
      id: "style-darts",
      priority: 0,
      initialState: null,
      slotless: true,
      modifyMatch: (rules) => ({ ...rules, ownDarts: darts }),
    });
  }
  if ([treble, double, outerBull, bull].some((width) => width !== 1)) {
    const { priority, scope } = ringScale;
    const numbers = { treble, double, outerBull, bull };
    effects.push({
      ...ringScale.create({ id: "style-rings", priority, scope, numbers }),
      slotless: true,
    });
  }
  if (sway !== 1) {
    const { priority, scope } = swayScale;
    const numbers = { factor: sway };
    effects.push({
      ...swayScale.create({ id: "style-sway", priority, scope, numbers }),
      slotless: true,
    });
  }
  return effects;
}

/** Reads a style's ID. The game must have it. */
export function readStyle(value: unknown, path: string): string {
  const id = readString(value, path);
  if (!hasStyle(id)) throw new DataError(`${path}: the game has no style ${id}`);
  return id;
}

/** Reads a run's gear: every number, within its limits. */
export function readGear(value: unknown, path: string): Gear {
  const fields = Object.keys(GEAR_LIMITS) as (keyof Gear)[];
  const g = readObject(value, path, fields);
  const read = (field: keyof Gear): number => {
    const { min, max, whole = false } = GEAR_LIMITS[field];
    return readNumber(g[field], `${path}.${field}`, { min, max, integer: whole });
  };
  return {
    darts: read("darts"),
    slots: read("slots"),
    sway: read("sway"),
    treble: read("treble"),
    double: read("double"),
    outerBull: read("outerBull"),
    bull: read("bull"),
    hazards: read("hazards"),
  };
}
