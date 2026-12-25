import type { Defended, RankingLine, RankingName } from "../ranking/types";
import type { JsonValue } from "../world/save";
import type { Person, PersonId, World } from "../world/types";
import type { EntryCheck, EventDraw, EventId, EventPlan, LeaveCheck, MatchResult } from "./types";

/**
 * What the rest of the career calls. Every function is pure: it returns a new world and leaves the
 * one it was given alone.
 */

/** The player as they enter the world. */
export type NewPlayer = Pick<
  Person,
  "first" | "last" | "nickname" | "country" | "age" | "average" | "finishing" | "nerve"
>;

/** What the career changes about the player from week to week. */
export type PlayerChange = Partial<
  Pick<
    Person,
    "first" | "last" | "nickname" | "country" | "average" | "finishing" | "nerve" | "form"
  >
>;

/** The player's own legs or sets first. */
export type PlayerResult = MatchResult;

export interface TourApi {
  /** A world with its people and two played seasons behind it, at week 1 of season 1. */
  createWorld(seed: string): World;
  addPlayer(world: World, player: NewPlayer): World;
  changePlayer(world: World, change: PlayerChange): World;

  /** All events of a season, in the order they start. */
  calendar(season: number): readonly EventPlan[];
  /** Whether the player can enter an event, and how. */
  checkEntry(world: World, event: EventId): EntryCheck;
  enterEvent(world: World, event: EventId): World;
  /** Whether the player can still leave an event, and if not, why. */
  checkLeave(world: World, event: EventId): LeaveCheck;
  leaveEvent(world: World, event: EventId): World;
  /** Empties `world.lapsed`, once what the player had paid for it is paid back. */
  clearLapsed(world: World): World;

  /**
   * Plays on until the player's next match is due (`world.due`), or the week is over and the
   * next one waits. Throws while a match is due.
   */
  playOn(world: World): World;
  /**
   * The result of the match that is due. Then `playOn` goes on. It may be of a shorter match than
   * the real one: tables that count legs scale it.
   */
  takeResult(world: World, result: PlayerResult): World;
  /** Rolls the match that is due from both players' numbers and takes its result. */
  simulateDue(world: World): World;
  /** The whole week, or the rest of it. The player's matches are simulated. */
  playWeek(world: World): World;

  /** A draw that is being played or still kept. Null otherwise. */
  drawOf(world: World, event: EventId): EventDraw | null;
  personOf(world: World, id: PersonId): Person;
  ranking(world: World, name: RankingName): readonly RankingLine[];
  /** What somebody loses from a ranking within the coming weeks if they win nothing. */
  defended(world: World, person: PersonId, name: RankingName, weeks: number): readonly Defended[];

  /** The world as a small JSON value to be saved (`world/save.ts`). */
  packWorld(world: World): JsonValue;
  /** A packed world, checked in full. Null for anything damaged. Never throws. */
  readWorld(value: unknown): World | null;
}
