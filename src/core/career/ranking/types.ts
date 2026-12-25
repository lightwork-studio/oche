import type { EventId } from "../tour/types";
import type { PersonId } from "../world/types";

export type RankingName =
  /** Prize money of ranking events over two years, holders of a card only. Decides nearly all. */
  | "world"
  /** Floor and Continental events of one year. */
  | "tour"
  | "floor"
  | "continental"
  | "challenge"
  | "next";

export interface RankingLine {
  /** From 1. */
  readonly place: number;
  readonly person: PersonId;
  readonly money: number;
}

/** Money that drops out of a ranking when a coming week ends. */
export interface Defended {
  readonly event: EventId;
  readonly money: number;
  /** The week at whose end it drops out. */
  readonly season: number;
  readonly week: number;
}
