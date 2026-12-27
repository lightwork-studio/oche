import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CAREER } from "../../core/career/game";
import { decodeNames, encodeNames } from "../../core/career/names/file";
import { type Names, nameEvent, worldMark } from "../../core/career/names/names";
import type { Career } from "../../core/career/types";
import { careerSaves } from "../../platform/career-save";
import { memorySaveStorage, type SaveStorage } from "../../platform/save-slot";
import type { CareerGameOptions } from "../../render/career-game";
import type { SceneContext, SceneView } from "../../render/view";
import { atFloorEvent } from "../../scenarios/career/board";
import type { DeskOptions } from "./desk";
import { NAMES_SLOT } from "./name-book";
import { createSavedCareer, savedCareers } from "./saved-career";

/** What the scene on show was made with: the pages, or the match at the board. */
const shown = vi.hoisted(() => ({ desk: null as unknown, game: null as unknown }));
const nothing = (): SceneView => ({
  update() {},
  render: () => true,
  resize() {},
  dispose() {},
});
vi.mock("./career-scene", () => ({
  createCareerScene: (options: unknown) => () => {
    Object.assign(shown, { desk: options, game: null });
    return nothing();
  },
}));
vi.mock("../../render/career-game", () => ({
  createCareerGame: (options: unknown) => {
    Object.assign(shown, { desk: null, game: options });
    return {};
  },
}));
vi.mock("../../render/throw-scene", () => ({ ocheScene: () => nothing() }));
vi.mock("./board-hud", () => ({ createBoardHud: () => ({}) }));

const desk = () => shown.desk as DeskOptions;
const game = () => shown.game as CareerGameOptions;

function open(
  storage: SaveStorage,
  reduced: () => boolean = () => false,
  onQuit?: () => void,
): SceneView {
  const settings = { reducedMotion: reduced, get: () => ({}) };
  const root = { clientWidth: 1280, clientHeight: 720 };
  return createSavedCareer(
    storage,
    onQuit === undefined ? {} : { onQuit },
  )({ root, settings } as unknown as SceneContext);
}

describe("the way to the board", () => {
  const due = atFloorEvent("saved");
  const taken: Career = CAREER.takeOn(due, "play");
  let storage: SaveStorage;
  beforeEach(() => {
    vi.stubGlobal("window", new EventTarget());
    storage = memorySaveStorage();
    expect(careerSaves(storage).save(due).ok).toBe(true);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("has a walk-on for a match that is new there, but not with reduced motion", () => {
    let reduced = false;
    const scene = open(storage, () => reduced);
    desk().onMatch?.(taken);
    scene.render();
    expect(game().walksOn?.()).toBe(true);
    reduced = true;
    expect(game().walksOn?.()).toBe(false);
  });

  it("has none for a match the player comes back to, from the office or after a reload", () => {
    const scene = open(storage);
    desk().onMatch?.(taken);
    scene.render();
    // Left before a dart was thrown, so nothing in the match says that it had begun.
    game().onLeave(taken, null);
    scene.render();
    desk().onMatch?.(taken);
    scene.render();
    expect(game().walksOn?.()).toBe(false);

    const reloaded = memorySaveStorage();
    expect(careerSaves(reloaded).save(taken).ok).toBe(true);
    const again = open(reloaded);
    desk().onMatch?.(taken);
    again.render();
    expect(game().walksOn?.()).toBe(false);
  });

  it("has the pages wait for a press after the title and after the board, but not as they open first", () => {
    const scene = open(storage);
    expect(desk().after).toBe(false);
    for (const end of ["onLeave", "onDone"] as const) {
      desk().onMatch?.(taken);
      scene.render();
      game()[end](taken, null);
      scene.render();
      expect(desk().after).toBe(true);
    }
    open(
      storage,
      () => false,
      () => {},
    );
    expect(desk().after).toBe(true);
  });

  it("has one again for the next match", () => {
    const scene = open(storage);
    desk().onMatch?.(taken);
    scene.render();
    const next = CAREER.takeOn(atFloorEvent("another"), "play");
    game().onDone(next, null);
    scene.render();
    desk().onMatch?.(next);
    scene.render();
    expect(game().walksOn?.()).toBe(true);
  });
});

describe("the player's names", () => {
  beforeEach(() => void vi.stubGlobal("window", new EventTarget()));
  afterEach(() => vi.unstubAllGlobals());

  it("last until the game is closed when they can't be saved, and are saved once that works", () => {
    const files = memorySaveStorage();
    expect(careerSaves(files).save(atFloorEvent("saved")).ok).toBe(true);
    let full = true;
    const storage: SaveStorage = {
      read: files.read,
      write(name, text) {
        if (full && name.startsWith(NAMES_SLOT)) throw new Error("the disk is full");
        files.write(name, text);
      },
    };
    const settings = { reducedMotion: () => false, get: () => ({}) };
    const root = { clientWidth: 1280, clientHeight: 720 };
    const careers = savedCareers(storage);
    /** From the title into the career. */
    const enter = () => {
      careers({ onQuit() {} })({ root, settings } as unknown as SceneContext);
      const { names } = desk();
      if (names === undefined) throw new Error("the career has no names");
      return names;
    };
    const says = enter().change((names) => nameEvent(names, "seaside", "Example Cup"));
    expect(says).toMatch(/until you close the game/);
    expect(enter().names.events.get("seaside")).toBe("Example Cup");
    expect(files.files.has(NAMES_SLOT)).toBe(false);
    full = false;
    expect(enter().trouble).toBeNull();
    expect(files.files.get(NAMES_SLOT)).toContain("Example Cup");
  });

  it("are the last to go from when the player comes back to their career", () => {
    const career = atFloorEvent("saved");
    const person = { id: 1, was: "Somebody Else", country: "NED", first: "Some", last: "Body" };
    const worlds = ["00000001", worldMark(career.world)];
    const names: Names = {
      events: new Map(),
      careers: worlds.map((world) => ({ world, people: [{ ...person, nickname: "" }] })),
    };
    const storage = memorySaveStorage({ [NAMES_SLOT]: encodeNames(names) });
    expect(careerSaves(storage).save(career).ok).toBe(true);
    open(storage);
    const { careers } = decodeNames(storage.files.get(NAMES_SLOT) ?? "");
    expect(careers.map(({ world }) => world)).toEqual([...worlds].reverse());
  });
});
