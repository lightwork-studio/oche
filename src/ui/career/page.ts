import type { Names } from "../../core/career/names/names";
import type { RankingName } from "../../core/career/ranking/types";
import type { EventId } from "../../core/career/tour/types";
import type { Career, MatchMode } from "../../core/career/types";
import type { PersonId } from "../../core/career/world/types";
import type { MenuPress } from "../../platform/controls";
import type { NameBook } from "./name-book";
import type { CareerSource } from "./source";

/** Where the player can go in the career, and with what the page opens. */
export type Page =
  | { readonly kind: "office" }
  | { readonly kind: "messages"; readonly message?: number }
  | { readonly kind: "calendar"; readonly event?: EventId }
  | { readonly kind: "rankings"; readonly list?: RankingName; readonly person?: PersonId }
  | { readonly kind: "draw"; readonly event?: EventId }
  | { readonly kind: "match" }
  | { readonly kind: "match-result" }
  /** `events` are those to look through, by default the last week's. */
  | { readonly kind: "event-result"; readonly events?: readonly EventId[] }
  | { readonly kind: "player"; readonly person?: PersonId }
  | { readonly kind: "history" }
  | { readonly kind: "training" }
  | { readonly kind: "money" }
  /** Opened for somebody or for an event, by its key (`core/career/names/events.ts`), or for all of them. */
  | { readonly kind: "names"; readonly person?: PersonId; readonly event?: string };

/** A page as the desk shows it. */
export interface PageView {
  readonly element: HTMLElement;
  /** What the bar at the top calls it. The office has the player there. */
  readonly title: string;
  /** Draws it anew from the source: as it opens, and when the career has changed. */
  draw(): void;
  /** What has the focus first. */
  first?(): HTMLElement | null | undefined;
  /** Takes a press for itself, and says whether it did. The arrows come here first, too. */
  press?(press: MenuPress): boolean;
  /** Whether the gamepad's page buttons turn something on it. */
  readonly pages?: boolean;
}

/** What a page can do. */
export interface Hands {
  source(): CareerSource;
  /**
   * Changes the career, keeps it and draws everything that shows it. False if another window has gone on with
   * it: then that one is on show, without the change, and nothing goes on from here.
   */
  change(to: (career: Career) => Career): boolean;
  go(page: Page): void;
  back(): void;
  /** The way on, from wherever the career waits. */
  goOn(): void;
  /** Takes on the match that is due. */
  takeOn(mode: MatchMode): void;
  /** Plays on to the next tournament, and asks about an open first where there is none for long. */
  skip(): void;
  /** Leaves this career for a new player. The old one is there until the new one begins. */
  startAnew(): void;
  /** Lays a question over the page until it is answered or put away. */
  ask(question: Question): void;
  /** The player's own names for people and events, which `source` has over all that it says. */
  readonly names: NameBook;
  /** Changes the names, and draws all that shows them. Gives what went wrong with keeping them, or null. */
  rename(to: (names: Names) => Names): string | null;
  /** Whether matches and drills can be played at the board. */
  readonly board: boolean;
}

export interface Question {
  readonly title: string;
  readonly text: string;
  /** What the button says that puts it away. */
  readonly close?: string;
  /**
   * The player didn't ask for it: it comes up over something they pressed for another reason. So for a moment
   * it takes no answer, or the second of two quick presses puts it away unread. It is for those they have asked
   * for, too, where that press could be an answer that loses something.
   */
  readonly unasked?: boolean;
  readonly answers: readonly {
    readonly id: string;
    readonly name: string;
    /** What it brings, under the name. */
    readonly text?: string;
    /** What it costs, at the end of the line. */
    readonly also?: string;
    readonly off?: boolean;
    /** For one that is switched: whether it is on. */
    readonly on?: boolean;
    /** The one that has the focus first. */
    readonly picked?: boolean;
    pick(): void;
  }[];
}

export type PageMaker<K extends Page["kind"]> = (
  hands: Hands,
  page: Extract<Page, { kind: K }>,
) => PageView;
