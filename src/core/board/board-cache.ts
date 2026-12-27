import { recent } from "../recent";
import { type BoardGeometry, boardGeometryKey } from "./geometry";

/**
 * Work kept per board, keyed by what the board is (`boardGeometryKey`) rather than by the object.
 * So a board resolved again from the same modifiers (a hazard that changes back, a new leg on the
 * same board, a resumed save) finds its work already done, and a board that only turns, which is
 * the same board turned, never makes new work at all.
 *
 * It keeps the `capacity` boards used most recently and lets older ones go, so a leg whose board
 * keeps changing can't grow it without bound.
 */
export interface BoardCache<T> {
  /** The value for `geometry`'s board, made with `create` the first time. */
  get(geometry: BoardGeometry, create: () => T): T;
  /** How many boards it holds now. */
  readonly size: number;
}

/** Enough for every board a leg goes through, with room to spare. */
export const BOARD_CACHE_CAPACITY = 24;

export function createBoardCache<T>(capacity = BOARD_CACHE_CAPACITY): BoardCache<T> {
  const entries = new Map<string, T>();
  return {
    get: (geometry, create) => recent(entries, boardGeometryKey(geometry), capacity, create),
    get size() {
      return entries.size;
    },
  };
}
