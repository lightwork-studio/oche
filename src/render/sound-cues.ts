import type { MissSurface, SoundCue } from "../audio/cues";
import type { BoardGeometry } from "../core/board/geometry";
import { ECONOMY } from "../core/content/economy";
import { NO_SHIFT } from "../core/play/board-motion";
import {
  conditionsOf,
  hazardLevel,
  type PlayConfig,
  type PlayEvent,
  type PlayState,
} from "../core/play/play";
import { cuckooDoor, cuckooOut } from "../core/play/startle";
import type { ShopAction, ShopRefusal, ShopResult } from "../core/run/shop";
import type { Vec2 } from "../core/vec2";
import { MM } from "./board/board-mesh";
import { boardBody } from "./board/layout";
import { lightLevel, unit } from "./flicker";
import type { VenueId } from "./venue";
import { surroundOf } from "./venues";

/**
 * What the leg sounds like beside its big moments (`juice.ts` has those): the throw, the gold, the
 * breath, the clock's last seconds, the hazards moving in, the lamp sagging and the cuckoo calling.
 *
 * `watchSounds` compares each step with what it kept of the last one. It only reads the leg, so
 * the leg plays the same with or without it.
 */
export interface SoundWatch {
  /** The leg it was watching. */
  readonly config: PlayConfig;
  /** The level of each hazard, in the config's order. */
  readonly levels: readonly number[];
  readonly breathing: boolean;
  /** The whole seconds left when the clock last ticked, or null while it isn't running out. */
  readonly ticked: number | null;
  /** Whether the lamp is in a dip. */
  readonly dim: boolean;
  /**
   * The leg's clock from which the next dip is heard again, in milliseconds, or null before the
   * first one.
   */
  readonly dipsFromMs: number | null;
  /** Whether the cuckoo's door is open, and whether the bird is out. */
  readonly door: boolean;
  readonly calling: boolean;
}

export interface WatchedStep {
  readonly state: PlayState;
  readonly config: PlayConfig;
  readonly events: readonly PlayEvent[];
  /** Whether the breathe key is held. */
  readonly breathe: boolean;
  readonly reducedMotion: boolean;
}

/** The clock ticks for the last seconds of a visit: as long as the timer shows as urgent. */
export const TICK_SECONDS = 5;

/** The lamp counts as sagging under this share of its light. */
const DIM_LEVEL = 0.9;

/**
 * After a dip that was heard, the least and the most time in which none is, in milliseconds. The
 * lamp sags up to 34 times a minute, for the whole leg, and that is for the eye.
 */
export const DIP_REST_MS = [15_000, 40_000] as const;

export function watchSounds(
  was: SoundWatch | null,
  { state, config, events, breathe, reducedMotion }: WatchedStep,
): { readonly watch: SoundWatch; readonly cues: readonly SoundCue[] } {
  const cues: SoundCue[] = [];
  // A new leg has its own hazards: what the last one had built up says nothing about them.
  const before = was?.config === config ? was : null;

  for (const event of events) {
    if (event.type === "released") cues.push({ name: "throw" });
    if (event.type === "timedOut") cues.push({ name: "time-up" });
    if (
      (event.type === "landed" || event.type === "timedOut") &&
      event.rewards.some((r) => r.gold > 0)
    ) {
      cues.push({ name: "gold" });
    }
  }

  const levels = (config.hazards ?? []).map((h) => hazardLevel(state.inForce[h.id]));
  let order = 0;
  (config.hazards ?? []).forEach((h, i) => {
    const level = levels[i] ?? 0;
    if (before !== null && level > (before.levels[i] ?? 0)) {
      cues.push({ name: "hazard", hazard: h.id, level, order: order++ });
    }
  });

  const yours = config.seats[state.turn]?.kind === "human";
  const throwing = state.phase === "aiming" || state.phase === "flight";
  const breathing = yours && throwing && breathe && state.thrower.breath.leftMs > 0;
  if (breathing !== (before?.breathing ?? false)) {
    cues.push({ name: breathing ? "breathe-in" : "breathe-out" });
  }

  const conditions = conditionsOf(state, config);
  let ticked: number | null = null;
  if (yours && throwing) {
    const left = Math.ceil((conditions.visitTimeMs - state.visitClockMs) / 1000 - 1e-9);
    if (left >= 1 && left <= TICK_SECONDS) {
      ticked = left;
      if (before?.ticked !== left) cues.push({ name: "tick", seconds: left });
    }
  }

  const { timeMs } = state;
  const dim = lightLevel(timeMs, conditions.flicker, reducedMotion) < DIM_LEVEL;
  let dipsFromMs = before?.dipsFromMs ?? null;
  if (dim && before !== null && !before.dim && timeMs >= (dipsFromMs ?? 0)) {
    cues.push({ name: "power-dip", again: dipsFromMs !== null });
    // How long it rests varies, and follows from the leg's clock alone, as the dips do.
    const [least, most] = DIP_REST_MS;
    dipsFromMs = timeMs + least + (most - least) * unit(Math.round(timeMs), 4);
  }

  // The door is the warning, and the bird calls as it comes out: on either player's visit, so the rhythm can
  // be learnt by ear. When the clock has just built up, that sound has both in it.
  const door = cuckooDoor(conditions.cuckoo, timeMs) > 0;
  const calling = cuckooOut(conditions.cuckoo, timeMs) > 0;
  if (order === 0 && state.phase !== "leg-over") {
    if (door && before?.door === false) cues.push({ name: "cuckoo-door" });
    if (calling && before?.calling === false) cues.push({ name: "cuckoo" });
  }

  return { watch: { config, levels, breathing, ticked, dim, dipsFromMs, door, calling }, cues };
}

/**
 * What a dart that scored nothing hit: the board's wire number ring, or what is round the board.
 * `roomFor` is the widest double the board's body holds, as in `boardBody`, and `shift` how far the
 * board had swung.
 */
export function missSurface(
  landing: Vec2,
  geometry: BoardGeometry,
  venue: VenueId,
  roomFor = 0,
  shift: Vec2 = NO_SHIFT,
): MissSurface {
  const { radius } = boardBody(geometry, roomFor);
  if (Math.hypot(landing.x - shift.x, landing.y - shift.y) <= radius) return "metal";
  return surroundOf(venue)(landing.x * MM, landing.y * MM, radius * MM);
}

/** How full the crowd meter is, from 0 to 1. */
export function crowdLevel(state: PlayState, config: PlayConfig): number {
  return state.economy.crowd / (config.economy ?? ECONOMY).crowd.max;
}

/** The refusals the shop says a dull no to: too dear, a full dart case, no rerolls left. */
const NO: readonly ShopRefusal[] = ["gold", "slots", "rerolls"];

/** What the shop's answer to an action sounds like, or null when nothing needs saying. */
export function shopCue(action: ShopAction, result: ShopResult): SoundCue | null {
  // A level is paid for like anything else.
  if (result.ok) return { name: action.type === "raise" ? "buy" : action.type };
  // The other refusals are for buttons that aren't on show, or a press too soon.
  return NO.includes(result.reason) ? { name: "no-money" } : null;
}
