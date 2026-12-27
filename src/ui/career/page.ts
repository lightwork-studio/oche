import type { RankingName } from "../../core/career/ranking/types";
import type { EventId } from "../../core/career/tour/types";
import type { Career, MatchMode } from "../../core/career/types";
import type { PersonId } from "../../core/career/world/types";
import type { MenuPress } from "../../platform/controls";
import type { CareerSource } from "./source";

/** Where the player can go in the career, and with what the page opens. */
export type Page =
  | { readonly kind: "office" }
  | { readonly kind: "messages"; readonly message?: number }
  | { readonly kind: "calendar"; readonly event?: EventId }
  | { readonly kind: "rankings"; readonly list?: RankingName; readonly person?: PersonId }
  | { readonly kind: "draw"; readonly event?: EventId }
  | { readonly kind: "match" }
  /** The drill of this slot of the week, or the one that has begun. */
  | { readonly kind: "drill"; readonly slot?: number }
  | { readonly kind: "match-result" }
  /** `events` are those to look through, by default the last week's. */
  | { readonly kind: "event-result"; readonly events?: readonly EventId[] }
  | { readonly kind: "player"; readonly person?: PersonId }
  | { readonly kind: "history" }
  | { readonly kind: "training" }
  | { readonly kind: "money" };

/** A page as the desk shows it. */
export interface PageView {
  readonly element: HTMLElement;
  /** What the bar at the top calls it. The office has the player there. */
  readonly title: string;
  /** Draws it anew from the source: as it opens, and when the career has changed. */
  draw(): void;
  /**
   * What has the focus first. Every page needs something, also if it is only there to be read: otherwise the
   * focus goes to what is nearest, such as the bar under the page, which always takes a press.
   */
  first(): HTMLElement | null | undefined;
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
  /** Goes to the board with the drill of a slot, or with the one that has begun. */
  practise(slot: number, partner?: PersonId): void;
  /** Plays on to the next tournament, and asks about an open first where there is none for long. */
  skip(): void;
  /** Leaves this career for a new player. The old one is there until the new one begins. */
  startAnew(): void;
  /** Lays a question over the page until it is answered or put away. */
  ask(question: Question): void;
  /**
   * Puts the focus where the player didn't move it, such as from a button that has gone. A page never calls
   * an element's own `focus()` for that: the next press may not be meant for what is there (`desk.ts`).
   */
  focus(to: HTMLElement | null | undefined): void;
  /** Whether matches and drills can be played at the board. */
  readonly board: boolean;
}

export interface Question {
  readonly title: string;
  readonly text: string;
  /** What the button says that puts it away. */
  readonly close?: string;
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
