import { beforeAll, describe, expect, it } from "vitest";
import { countOf, resultOfDrill } from "../core/career/drills/drill";
import { CAREER } from "../core/career/game";
import { evenAttributes } from "../core/career/player/attributes";
import { newPlayer } from "../core/career/testing/careers";
import { pointAt } from "../core/career/testing/drilling";
import { type Career, DRILLS, type DrillKind } from "../core/career/types";
import type { PlayEvent } from "../core/play/play";
import { LEAVE_WAIT_MS, onLeave } from "../platform/leaving";
import { memorySaveStorage } from "../platform/save-slot";
import type { OpponentPace } from "../platform/settings";
import { boardKeeping, keepCareer } from "../ui/career/keeping";
import { PRESS_GUARD_MS } from "./career-game";
import { createDrillGame, type DrillGame } from "./drill-game";
import { cuesFor } from "./juice";
import { SCREEN_GUARD_MS } from "./run-scene";

const DT = 1000 / 120;

let begun: Career;
beforeAll(() => {
  begun = CAREER.create(newPlayer("drill game"));
}, 60_000);

const planned = (drill: DrillKind): Career =>
  CAREER.setSlot(begun, 0, { do: "train", drill }, "week");
const atBoard = (drill: DrillKind): Career => CAREER.startDrill(planned(drill), 0);

interface Table {
  readonly game: DrillGame;
  readonly kept: Career[];
  readonly page: EventTarget & { hidden: boolean };
  /** How long each save as the page was left could still take. */
  readonly haste: number[];
  left: Career | null;
  /** What was said as it was left. */
  note: string | null;
}

function sitDown(
  career: Career,
  answer: {
    readonly note?: string | null;
    readonly career?: Career;
    /** What reading a save back says is wrong. */
    readonly unproven?: string | null;
  } = {},
  pace: OpponentPace = "normal",
  unsaved = false,
  page = Object.assign(new EventTarget(), { hidden: false }),
  more: Partial<Parameters<typeof createDrillGame>[0]> = {},
): Table {
  const kept: Career[] = [];
  const haste: number[] = [];
  const table = { kept, page, haste, left: null, note: null } as unknown as {
    -readonly [K in keyof Table]: Table[K];
  };
  table.game = createDrillGame({
    career,
    api: CAREER,
    page: { events: page, hidden: () => page.hidden },
    pace: () => pace,
    unsaved,
    keep(next, leftMs) {
      kept.push(next);
      if (leftMs !== undefined) haste.push(leftMs());
      return { note: null, ...answer };
    },
    overtaken: () => false,
    prove: () => answer.unproven ?? null,
    onLeave: (next, note) => {
      table.left = next;
      table.note = note;
    },
    ...more,
  });
  return table;
}

/** Plays on, with hardly any sway and a moment for each dart, until `until` says stop. */
function play(
  game: DrillGame,
  until: (game: DrillGame) => boolean,
  wide = false,
  look: (events: readonly PlayEvent[]) => void = () => {},
): PlayEvent[] {
  const events: PlayEvent[] = [];
  for (let i = 0; !until(game); i++) {
    if (i > 200_000) throw new Error("it never gets there");
    if (game.waiting) {
      game.idle?.(DT);
      continue;
    }
    const { phase, turn, phaseMs } = game.state;
    const { drill } = game.now();
    const ready = turn === 0 && phase === "aiming" && phaseMs > 300;
    const aim = wide ? { x: 250, y: 0 } : countOf(drill).over ? null : pointAt(drill);
    const now = game.step({ aim, breathe: true, throw: ready, swayLeft: 0.1 }, DT);
    look(now);
    events.push(...now);
  }
  return events;
}

const isOver = (game: DrillGame): boolean => game.now().over !== null;
/** Time goes by as in the scene, and nobody presses anything. */
function idle(game: DrillGame, ms: number): void {
  for (let gone = 0; gone < ms; gone += DT) {
    if (game.waiting) game.idle?.(DT);
    else game.step({ aim: null, breathe: false, throw: false }, DT);
  }
}
const darts = (game: DrillGame): number => countOf(game.now().drill).done;
/** Whether any go at 121 was finished with a dart that wasn't the third of its visit. */
const early = (game: DrillGame): boolean =>
  game.now().drill.notes.some((thrown) => thrown > 0 && thrown % 3 !== 0);

describe("a drill at the board", () => {
  it.each(DRILLS)("%s: is played to its result, which the career has once", (kind) => {
    const table = sitDown(atBoard(kind), {}, "instant");
    const { game, kept } = table;
    play(game, isOver);
    const { over, drill } = game.now();
    const last = kept.at(-1) as Career;
    expect(last.drill).toBeNull();
    expect(last.week.done).toHaveLength(1);
    expect(last.week.done[0]).toMatchObject({ slot: 0, activity: { do: "train", drill: kind } });
    expect(last.bests.drills).toMatchObject([{ drill: kind, score: resultOfDrill(drill).score }]);
    expect(over).toMatchObject({ newBest: true, gains: last.week.done[0]?.gains });
    // Nothing that happens to the page now counts anything again.
    const saves = kept.length;
    table.page.dispatchEvent(new Event("pagehide"));
    table.page.dispatchEvent(new Event("blur"));
    game.leave();
    game.stop();
    expect(kept).toHaveLength(saves);
    expect(game.waiting).toBe(true);
    idle(game, SCREEN_GUARD_MS + DT);
    game.goOn();
    expect(table.left).toBe(last);
  });

  it("keeps its result up until the player could have seen it, however often they press", () => {
    const table = sitDown(atBoard("pressure"));
    const { game } = table;
    play(game, (g) => countOf(g.now().drill).over);
    for (let ms = 0; !isOver(game); ms += DT) {
      if (ms > 5000) throw new Error("the result never comes up");
      game.goOn();
      idle(game, DT);
    }
    for (let ms = 0; ms < SCREEN_GUARD_MS - 2 * DT; ms += DT) {
      game.goOn();
      expect(table.left).toBeNull();
      expect(game.now().unread).toBe(true);
      idle(game, DT);
    }
    idle(game, 3 * DT);
    expect(game.now().unread).toBe(false);
    game.goOn();
    expect(table.left?.week.done).toHaveLength(1);
  });

  it("has its result saved before the player sees it", () => {
    const { game, kept } = sitDown(atBoard("pressure"));
    play(game, (g) => countOf(g.now().drill).over);
    expect(game.now().over).toBeNull();
    expect(kept.at(-1)?.drill).toBeNull();
  });

  it("brings no less than by itself when nothing goes in, and more when it does", () => {
    const byItself = CAREER.previewSlot(planned("doubles-ladder"), {
      do: "train",
      drill: "doubles-ladder",
    }).gains.finishing as number;
    const bad = sitDown(atBoard("doubles-ladder"));
    play(bad.game, isOver, true);
    expect(bad.game.now().over).toMatchObject({ score: 0, factor: 1 });
    expect(bad.game.now().over?.gains.finishing).toBe(byItself);
    const good = sitDown(atBoard("doubles-ladder"));
    play(good.game, isOver);
    expect(good.game.now().over?.gains.finishing).toBeGreaterThan(byItself);
  });
});

describe("stopping", () => {
  it("keeps a breath with its dart, as it leaves the hand", () => {
    const { game, kept } = sitDown(atBoard("long-breath"));
    play(game, (g) => g.state.darts.length === 1);
    expect(game.state.phase).toBe("flight");
    expect(kept).toHaveLength(1);
  });

  it("never has more than three darts to throw again, also after a finish or a bust", () => {
    // Somebody good enough to finish from 121 with the first or second dart of a visit now and then.
    const good = { ...planned("one-two-one"), attributes: evenAttributes(70) };
    const { game, kept } = sitDown(CAREER.startDrill(good, 0));
    let [saves, since, most] = [0, 0, 0];
    play(
      game,
      (g) => {
        if (kept.length > saves) [saves, since] = [kept.length, 0];
        most = Math.max(most, since);
        return isOver(g);
      },
      false,
      (events) => {
        since += events.filter((e) => e.type === "released").length;
      },
    );
    // One of the goes was finished with the first or second dart of a visit.
    const done = kept.at(-1)?.bests.drills[0]?.score ?? 0;
    expect(done).toBeGreaterThan(121);
    expect(early(game)).toBe(true);
    expect(most).toBeLessThanOrEqual(3);
  });

  it("keeps the drill as the settings open over it", () => {
    const { game, kept } = sitDown(atBoard("clock"));
    play(game, (g) => g.state.phase === "aiming" && g.state.phaseMs > 200);
    game.settingsOver?.(true);
    expect(kept).toHaveLength(1);
    expect(sitDown(kept[0] as Career).game.state).toEqual(game.state);
    expect(game.paused).toBe(true);
  });

  it("tries again to save a result that couldn't be, and counts it once", () => {
    const answer: { note: string | null } = { note: "The disk is full." };
    const { game, kept, page } = sitDown(atBoard("pressure"), answer);
    play(game, isOver);
    expect(game.now().problem).toBe("The disk is full.");
    const saves = kept.length;
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(saves + 1);
    answer.note = null;
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(saves + 2);
    expect(game.now().problem).toBeNull();
    // Saved now, so there is nothing left to try.
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(saves + 2);
    expect(kept.at(-1)).toBe(kept[saves - 1]);
    expect(kept.at(-1)?.week.done).toHaveLength(1);
  });

  it("saves a drill it was given unsaved, before the settings and within the time there is", () => {
    const page = Object.assign(new EventTarget(), { hidden: false });
    const keptBefore: number[] = [];
    // They ask first, and still come after it.
    const stay = onLeave(page, "settings", () => keptBefore.push(table.kept.length));
    const table = sitDown(atBoard("pressure"), {}, "normal", true, page);
    page.dispatchEvent(new Event("pagehide"));
    stay();
    expect(keptBefore).toEqual([1]);
    expect(table.haste).toHaveLength(1);
    expect(table.haste[0]).toBeLessThanOrEqual(LEAVE_WAIT_MS);
    table.game.dispose?.();
    page.dispatchEvent(new Event("pagehide"));
    expect(table.kept).toHaveLength(1);
  });

  it("tells of a save that can't be read back, and tries again", () => {
    const answer: { unproven: string | null } = { unproven: null };
    const table = sitDown(atBoard("pressure"), answer);
    const { game, kept, page } = table;
    answer.unproven = "it can't be read back";
    game.pause?.();
    expect(game.now().problem).toBe("it can't be read back");
    const tried = kept.length;
    answer.unproven = null;
    page.dispatchEvent(new Event("pagehide"));
    expect(kept).toHaveLength(tried + 1);
    expect(game.now().problem).toBeNull();
    // Also of the last one before the office.
    answer.unproven = "it can't be read back";
    game.leave();
    expect(table.note).toBe("it can't be read back");
  });

  it("reads the save of a visit back before the next one", () => {
    const answer: { unproven: string | null } = { unproven: null };
    const { game, kept } = sitDown(atBoard("clock"), answer);
    play(game, (g) => g.state.phase === "visit-over");
    expect(kept).toHaveLength(1);
    expect(game.now().problem).toBeNull();
    answer.unproven = "it can't be read back";
    play(game, (g) => g.state.darts.length === 0);
    expect(game.now().problem).toBe("it can't be read back");
    // The next save is another try.
    answer.unproven = null;
    play(game, () => kept.length > 1);
    expect(game.now().problem).toBeNull();
  });

  it("keeps the drill with the last dart of a visit, as it leaves the hand", () => {
    const { game, kept } = sitDown(atBoard("hundred-at-twenty"));
    play(game, (g) => g.state.darts.length === 3);
    expect(game.state.phase).toBe("flight");
    expect(kept).toHaveLength(1);
    // From there the dart lands where it was going to.
    const again = sitDown(kept[0] as Career);
    for (const g of [game, again.game]) play(g, (now) => now.state.phase === "visit-over");
    expect(again.game.state.darts).toEqual(game.state.darts);
  });

  it.each(["pagehide", "blur", "visibilitychange"])("loses nothing on %s", (type) => {
    const { game, kept, page } = sitDown(atBoard("clock"));
    play(game, (g) => darts(g) >= 4 && g.state.phase === "aiming" && g.state.phaseMs > 200);
    page.hidden = true;
    page.dispatchEvent(new Event(type));
    const back = sitDown(kept.at(-1) as Career).game;
    expect(countOf(back.now().drill)).toEqual(countOf(game.now().drill));
    expect(back.state).toEqual(game.state);
  });

  it("says that a press which brings the next darts is spent, and no other one is", () => {
    const { game } = sitDown(atBoard("pressure"));
    const press = { aim: null, breathe: false, throw: false, pressed: true };
    game.step(press, DT);
    expect(game.pressSpent).toBe(false);
    play(game, (g) => g.now().canSkip);
    for (let ms = 0; ms < PRESS_GUARD_MS; ms += DT) game.step({ ...press, pressed: false }, DT);
    expect(game.now().canSkip).toBe(true);
    game.step(press, DT);
    expect(game.pressSpent).toBe(true);
    expect(game.state.darts).toHaveLength(0);
    game.step(press, DT);
    expect(game.pressSpent).toBe(false);
  });

  it("goes on to the same end, however often it is left and come back to", () => {
    const whole = sitDown(atBoard("pressure"));
    play(whole.game, isOver);
    let career = atBoard("pressure");
    let end: DrillGame | null = null;
    for (let stop = 200; end === null; stop += 350) {
      const table = sitDown(career);
      let steps = 0;
      play(table.game, (g) => isOver(g) || (countOf(g.now().drill).over ? false : ++steps > stop));
      if (isOver(table.game)) end = table.game;
      else {
        table.game.leave();
        career = table.left as Career;
        expect(career.week.done).toEqual([]);
      }
    }
    expect(end.now().over).toEqual(whole.game.now().over);
  });

  it("brings what it brings by itself when it is stopped for good, and can't be begun again", () => {
    const table = sitDown(atBoard("long-breath"));
    play(table.game, (g) => darts(g) >= 5);
    table.game.stop();
    const { left } = table;
    if (left === null) throw new Error("it wasn't left");
    const alone = CAREER.previewSlot(begun, { do: "train", drill: "long-breath" }).gains;
    expect(left.week.done[0]?.gains).toEqual(alone);
    expect(left.bests.drills).toEqual([]);
    expect(() => CAREER.startDrill(left, 0)).toThrow();
  });

  it("stands still in a pause, throws nothing right after it, and tells what couldn't be saved", () => {
    const { game, page } = sitDown(atBoard("clock"), { note: "The disk is full." });
    play(game, (g) => g.state.phase === "aiming" && g.state.phaseMs > 100);
    page.dispatchEvent(new Event("blur"));
    expect(game.paused).toBe(true);
    expect(game.now().problem).toBe("The disk is full.");
    game.resume?.();
    expect(game.paused).toBe(false);
    game.step({ aim: { x: 0, y: 0 }, breathe: false, throw: true }, DT);
    expect(game.state.phase).toBe("aiming");
  });

  it("ends here when the career has gone on elsewhere", () => {
    const elsewhere = planned("clock");
    const table = sitDown(atBoard("clock"), { career: elsewhere });
    play(table.game, (g) => g.state.phaseMs > 100);
    table.page.dispatchEvent(new Event("blur"));
    expect(table.left).toBe(elsewhere);
  });
});

describe("another window", () => {
  it.each(["pause", "settings"])(
    "that has gone on with the career while the drill stood still has no dart thrown here: %s",
    (stop) => {
      const storage = memorySaveStorage();
      const mine = keepCareer(storage);
      const career = atBoard("clock");
      mine.keep(career, { fresh: true });
      const table = sitDown(career, {}, "normal", false, undefined, boardKeeping(mine, career));
      const { game } = table;
      const now = { held: false };
      const { read } = storage;
      storage.read = (name) => {
        if (now.held) throw new Error("EBUSY");
        return read(name);
      };
      const stand = (): void => {
        if (stop === "pause") game.pause?.();
        else game.settingsOver?.(true);
        expect(game.paused).toBe(true);
      };
      const goOn = (): void => {
        if (stop === "pause") game.resume?.();
        else game.settingsOver?.(false);
      };
      play(game, (g) => darts(g) >= 1 && g.state.phase === "aiming");
      stand();
      goOn();
      expect(game.paused).toBe(false);
      expect(table.left).toBeNull();

      stand();
      const other = keepCareer(storage);
      const { career: there } = other.open();
      if (there === null) throw new Error("no career is saved");
      const over = CAREER.finishDrill(there, null);
      expect(other.keep(over, { fresh: false }).saved).toBe(true);
      // While nobody can say what is in the file, the drill goes on.
      now.held = true;
      goOn();
      expect(game.paused).toBe(false);
      expect(game.now().problem).toBeNull();
      expect(table.left).toBeNull();
      // Still held, so that the save on the way into the menu doesn't find the other one first.
      stand();
      now.held = false;
      const { timeMs } = game.state;
      goOn();
      expect(table.left?.step).toBe(over.step);
      expect(table.left?.drill).toBeNull();
      expect(table.left?.week.done).toHaveLength(1);
      expect(table.note).toContain("went on in another window");
      expect(game.state.timeMs).toBe(timeMs);
    },
  );
});

describe("a press between two visits", () => {
  it("brings the next darts, and throws none", () => {
    const { game } = sitDown(atBoard("clock"));
    play(game, (g) => g.state.phase === "visit-over" && g.state.phaseMs > 100);
    expect(game.now().canSkip).toBe(true);
    game.step({ aim: null, breathe: false, throw: true, pressed: true }, DT);
    expect(game.state.darts).toEqual([]);
    game.step({ aim: null, breathe: false, throw: true, pressed: true }, DT);
    expect(game.state.phase).toBe("aiming");
  });

  it("ends a partner's visit", () => {
    const { game } = sitDown(atBoard("practice-match"));
    play(game, (g) => g.state.turn === 1);
    game.goOn();
    game.step({ aim: null, breathe: false, throw: false }, DT);
    expect(game.state.phase).toBe("visit-over");
  });
});

describe("how a drill sounds", () => {
  it("calls a double that was asked for, and the room answers only under pressure", () => {
    for (const [kind, crowd] of [
      ["doubles-ladder", false],
      ["pressure", true],
    ] as const) {
      const { game } = sitDown(atBoard(kind));
      let heard = null;
      for (let i = 0; heard === null && i < 20_000; i++) {
        const events = play(game, (g) => g.state.darts.some((d) => d.stuck));
        const cues = game.cues?.(cuesFor(events, game.config.seats), events, false);
        if (cues?.callout != null) heard = cues;
        else play(game, (g) => !g.state.darts.some((d) => d.stuck));
      }
      expect(heard?.callout?.text).toMatch(/^DOUBLE \d+$/);
      expect(heard?.crowd !== null).toBe(crowd);
      if (crowd) expect(heard?.crowd?.kind).toBe("cheer");
    }
  });

  it("groans at a double that was missed under pressure", () => {
    const { game } = sitDown(atBoard("pressure"));
    const heard: (string | undefined)[] = [];
    play(
      game,
      () => heard.length > 0,
      true,
      (events) => {
        if (!events.some((e) => e.type === "landed")) return;
        heard.push(game.cues?.(cuesFor(events, game.config.seats), events, false).crowd?.kind);
      },
    );
    expect(heard).toEqual(["groan"]);
  });
});
