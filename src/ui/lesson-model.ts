import { ANSWER, HELP, type LessonStep, type LessonView } from "../core/lesson/lesson";
import type { ShopView } from "../core/run/shop";
import type { Seen } from "../platform/settings";
import type { LostPicture } from "../render/lost-picture";
import { count } from "./count";
import type { HudModel } from "./hud-model";
import { heldBy, shopOf } from "./hud-model";

/**
 * What the lesson and the first runs' hints put on the HUD, as plain data (`hud.ts`,
 * `lesson-panel.ts`).
 *
 * The lesson says one thing at a time, in a sentence or two, in a strip under the board. The rest of the
 * HUD comes up as it is taught: the scoreboard and the clock with the first visit, the gold with the first
 * leg won. Where a line names a control it has a placeholder, `{aim}`, `{throw}` or `{breathe}`, which the
 * panel fills in with the player's own (`doingOf` in `controls-model.ts`), since they may change device in
 * the middle of a sentence.
 */
export interface HudGuideInput {
  /** How the title offers the lesson, or null off the title. */
  readonly title: "new" | "known" | null;
  /** The lesson, while it is on. */
  readonly lesson: HudLessonInput | null;
  /** The hint of a first run on show. */
  readonly hint: Exclude<Seen, "lesson"> | null;
}

export interface HudLessonInput extends LessonView {
  /** The step's place in the lesson, from 1, and how many there are. */
  readonly number: number;
  readonly count: number;
  readonly screen: "shop" | "end" | null;
  readonly paused: boolean;
  /** Whether the graphics card has lost the picture, which holds the pause. */
  readonly lostPicture?: LostPicture | null;
  /** Whether it stands still for the settings over it. */
  readonly held?: boolean;
  readonly shop: ShopView | null;
}

/** The lesson's strip. */
export interface HudLesson {
  /** `Lesson 3 of 11`. */
  readonly label: string;
  /** What to do, or how it went, with placeholders for the controls. */
  readonly text: string;
  /** Whether the text is the step's task, a word on how well it went, or one after a miss. */
  readonly tone: "task" | "good" | "again";
  /** The parts of the HUD that have been taught. */
  readonly shows: { readonly score: boolean; readonly gold: boolean };
}

/** The lesson on the title. */
export interface HudLessonOffer {
  readonly label: string;
  /** Whether it is the title's first button, for somebody new. */
  readonly first: boolean;
}

/** A hint of a first run, beside the board. */
export interface HudTip {
  readonly id: "hazard" | "bust";
  readonly name: string;
  readonly text: string;
}

const TIPS: Readonly<Record<HudTip["id"], HudTip>> = {
  hazard: {
    id: "hazard",
    name: "Hazards",
    text: "They build up visit by visit, and start from nothing next leg. The shop sells an answer to most.",
  },
  bust: {
    id: "bust",
    name: "Bust",
    text: "Past 0, down to 1, or on 0 without a double. The score goes back to where the visit began.",
  },
};

const SHOP_TIP =
  "What you buy works until the run ends, and most of it can be raised in your dart case. Upgrades of a kind make a set, which gives a bonus on top.";

/** The steps that come before the scoreboard and the clock, and those before the gold. */
const BARE: ReadonlySet<LessonStep> = new Set(["aim", "throw", "sway", "breath"]);
const UNPAID: ReadonlySet<LessonStep> = new Set([...BARE, "visit", "treble", "bust"]);

/** `model` with what the lesson or a first run's hint changes of it. */
export function withGuideOn(model: HudModel, guide: HudGuideInput | null): HudModel {
  if (guide === null) return model;
  if (guide.lesson !== null) return inLesson(model, guide.lesson);
  const { screen } = model;
  if (screen?.kind === "title" && guide.title !== null) {
    const first = guide.title === "new" && screen.resume === null;
    const label = first ? "Learn to play · 3 minutes" : "How to play";
    return { ...model, screen: { ...screen, lesson: { label, first } } };
  }
  if (guide.hint === null) return model;
  if (guide.hint === "shop") {
    return screen?.kind === "shop" ? { ...model, screen: { ...screen, tip: SHOP_TIP } } : model;
  }
  const room = screen === null && model.result === null && model.earned.length === 0;
  return room ? { ...model, tip: TIPS[guide.hint] } : model;
}

function inLesson(model: HudModel, lesson: HudLessonInput): HudModel {
  const { step, screen, paused } = lesson;
  const score = !BARE.has(step);
  const gold = !UNPAID.has(step);
  const atOche = screen === null;
  return {
    ...model,
    turn: score && atOche ? model.turn : null,
    // The way out is only marked where the lesson is about it.
    checkout: step === "double" ? model.checkout : null,
    timer: score && atOche ? model.timer : null,
    economy: gold ? model.economy : null,
    result: null,
    screen:
      screen === "end"
        ? {
            kind: "lesson-end",
            title: "You'll do",
            line: "In a run you take turns with an opponent, and the first to reach 0 wins the leg. Every pub is harder than the last.",
          }
        : screen === "shop" && lesson.shop !== null
          ? {
              ...shopOf({ view: lesson.shop, leg: 0, venue: "", opponent: "" }, 1),
              line: shopLine(lesson.shop),
              lesson: true,
            }
          : null,
    pause: paused
      ? {
          title: "Paused",
          line: `In the lesson, ${lesson.number} of ${lesson.count}. Nothing in it counts for your record book.`,
          seed: null,
          uncounted: null,
          note: null,
          held: heldBy(lesson.lostPicture ?? null, false),
          quit: "Leave the lesson",
        }
      : null,
    held: lesson.held === true,
    pausable: !paused && screen !== "end",
    notice: null,
    earned: [],
    tip: null,
    lesson: atOche
      ? {
          label: `Lesson ${lesson.number} of ${lesson.count}`,
          ...said(model, lesson),
          shows: { score, gold },
        }
      : null,
  };
}

/** What to do in the shop, by what is on the counter now: a reroll may have taken anything off it. */
function shopLine({ owned, offers, staples }: ShopView): string {
  if (owned.length > 0) return "Yours until the end of the run. Continue when you've seen enough.";
  const buys = [...offers, ...staples].filter((o) => o?.blocked === null);
  if (buys.length === 0) {
    return "The gold you have left buys nothing here. Continue when you've seen enough.";
  }
  const answer = buys.find((o) => o?.id === ANSWER);
  const what =
    answer == null
      ? "Buy something that sounds useful."
      : `Buy something: ${answer.name} will come in handy next.`;
  return `This is what gold is for, between legs. ${what}`;
}

type Said = Pick<HudLesson, "text" | "tone">;

/** What the strip says now. */
function said(model: HudModel, lesson: HudLessonInput): Said {
  const { step, done, trouble, tries } = lesson;
  if (done) return { text: praise(model, lesson), tone: "good" };
  const again = trouble === null ? null : retry(model, lesson);
  if (again !== null) return { text: again, tone: "again" };
  // A leg that has moved on since the last miss is about where it stands now.
  return { text: task(model, lesson), tone: tries > 0 && step === "double" ? "again" : "task" };
}

const leftOf = (model: HudModel): number => model.players[0]?.score ?? 0;

function task(model: HudModel, { step, answered }: HudLessonInput): string {
  const left = leftOf(model);
  switch (step) {
    case "aim":
      return "{aim} until the ring rests on the 20, at the top of the board. The ring is where your dart will go.";
    case "throw":
      return "{throw} to throw. Put one in the 20.";
    case "sway":
      return "Real hands drift, and the ring drifts with them. Throw as it crosses the 20.";
    case "breath":
      return "{breathe} to steady your breath, and the drift settles. Throw at the 20 before it runs out, or let go for another.";
    case "visit":
      return "A leg starts on 501 and counts down to exactly 0. Three darts a visit, before the clock at the top runs out.";
    case "treble":
      return "Treble: the thin inner ring, counts three times. Go for the one in the 20, worth 60.";
    case "bust":
      return `Only ${left} left. Score more than that and you bust: the visit counts for nothing. Try it, with a 20.`;
    case "double":
      return out(model, left);
    case "shop":
      return "";
    case "hazard":
      return "Some legs bring a hazard. It is announced on the right, and builds up as you throw. Throw your three darts.";
    case "turning":
      return answered
        ? "Now the board turns, and your Sea Legs slow it down. Hit the 20 where it is going to be."
        : "Now the board turns, and the shop sells things that slow it down. Hit the 20 where it is going to be.";
  }
}

/** What finishes the leg from `left`. */
function out(model: HudModel, left: number): string {
  if (left === 40) {
    return "A leg has to end on a double: the thin outer ring, counts twice. You have 40 left, so hit the double 20.";
  }
  const [first, ...more] = model.checkout ?? [];
  // Nobody has the bull's 50 left here: the step starts on 40.
  if (first !== undefined && more.length === 0) {
    return `${left} left now, so the double ${first.slice(1)} wins it.`;
  }
  if (first !== undefined) {
    return `${left} left, and no double is worth that. The way out is chalked up on the left, dart by dart.`;
  }
  return `${left} left, and one dart won't end it. Throw it away: you get another go.`;
}

/** A word after a try that went wrong, with what to do, or null to say the task again. */
function retry(model: HudModel, { step, trouble, tries, over }: HudLessonInput): string | null {
  // Only while the darts are still in the board. Then it is about the task again.
  if (trouble === "time") {
    return over ? "Out of time. No harm done: you get three more darts." : null;
  }
  const steadier = tries < HELP.length;
  switch (step) {
    case "throw":
      return "Not the 20, and nobody saw. {throw} to throw again.";
    case "sway":
      return steadier
        ? "Missed, no harm done. Your hand is steadier now: wait for the 20, then throw."
        : "Missed, no harm done. Wait until the ring crosses the 20, then throw.";
    case "breath":
      return trouble === "no-breath"
        ? "That one left without a steady breath. {breathe}, let the ring settle, then throw."
        : "Not the 20 yet. {breathe}, let the ring settle on the 20, then throw.";
    case "bust":
      if (over) {
        return leftOf(model) === 0
          ? "Nothing left, on a double: that wins a leg. Now go past it, from 12 again."
          : `No bust: you still have ${leftOf(model)} left. Once more from 12, with something bigger.`;
      }
      return leftOf(model) === 12
        ? "Not a bust yet. You have 12 left, so anything bigger does it: hit the 20."
        : null;
    case "double":
      if (over && trouble === "missed") return "Not out this time. You get another go, from 40.";
      if (leftOf(model) !== 40) return null;
      if (trouble === "bust") {
        return "Bust, so it is 40 again. The double 20 is the thin bed at the very top.";
      }
      return `Back on 40${steadier ? ", with a steadier hand" : ""}. The double 20 is the thin bed at the very top.`;
    case "turning":
      return "Not the 20, and it keeps moving. Aim a little ahead of it, clockwise.";
    default:
      return null;
  }
}

function praise(model: HudModel, { step, treble }: HudLessonInput): string {
  switch (step) {
    case "aim":
      return "That's the one.";
    case "throw":
      return "In the 20. That is most of the game.";
    case "sway":
      return "Timed like a regular.";
    case "breath":
      return "Good. In a leg you get one breath a visit, so spend it where it counts.";
    case "visit":
      return `${count(model.visit.total)} scored, ${leftOf(model)} to go. That is a visit.`;
    case "treble":
      return treble
        ? "A treble: three times the number, with one dart."
        : "Thin, isn't it? A plain 20 is no bad miss.";
    case "bust":
      return `Bust, so you are back on ${leftOf(model)}. Leaving 1 is a bust too: no double is worth 1.`;
    case "double":
      return "Leg won. With 50 left, the bull wins it too. Good darts pay gold, and a win pays best.";
    case "shop":
      return "";
    case "hazard":
      return "Here it comes.";
    case "turning":
      return "There. It takes more than that to put you off.";
  }
}

/** What the player does with their controls, as the start of a sentence. */
export interface Doing {
  readonly aim: string;
  readonly throw: string;
  readonly breathe: string;
}

/** `text` with the player's own controls in it. */
export function withControls(text: string, doing: Doing): string {
  return text.replace(/\{(aim|throw|breathe)\}/g, (_, what: keyof Doing) => doing[what]);
}
