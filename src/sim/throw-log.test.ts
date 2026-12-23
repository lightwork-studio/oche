import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import { hitTest } from "../core/board/hit-test";
import type { Effect } from "../core/effects/effect";
import { createPipeline } from "../core/effects/pipeline";
import { DEFAULT_PLAY_TIMING } from "../core/play/play";
import { createRng } from "../core/rng";
import { createBot } from "./bots";
import { practise, readThrowLog, THROW_LOG_FORMAT, writeThrowLog } from "./throw-log";

const practice = (darts: number, visitTimeMs?: number) =>
  practise(createBot("human", 3, createRng("log")), {
    seed: "log",
    darts,
    startScore: 501,
    board: NO_MODIFIERS,
    ...(visitTimeMs === undefined ? {} : { visitTimeMs }),
  });

describe("a throw log", () => {
  it("comes back from its text as it went in", () => {
    const { throws } = practice(80);
    const text = writeThrowLog(throws);
    expect(text.split("\n")[0]).toContain(THROW_LOG_FORMAT);
    expect(readThrowLog(text)).toEqual(throws);
    expect(readThrowLog(text.replaceAll("\n", "\r\n"))).toEqual(throws);
    expect(readThrowLog(writeThrowLog([]))).toEqual([]);
  });

  it("follows the score, the darts and the clock of each visit", () => {
    const { throws, legDarts } = practice(120);
    expect(throws).toHaveLength(120);
    expect(throws[0]).toMatchObject({ leg: 0, visit: 0, dart: 0, left: 501 });
    expect(legDarts.length).toBeGreaterThan(1);
    throws.forEach((t, i) => {
      expect(t.visitMs).toBe(DEFAULT_PLAY_TIMING.visitTimeMs);
      expect(t.stillMs).toBeLessThanOrEqual(t.aimMs);
      if (t.dart === 0) expect(t.clockMs).toBe(t.visitMs);
      const before = throws[i - 1];
      if (before === undefined || t.dart === 0) return;
      expect(t.visit).toBe(before.visit);
      expect(Math.abs(before.clockMs - before.aimMs - t.clockMs)).toBeLessThanOrEqual(2);
    });
  });

  it("puts each dart on the board at rest, however the board turns and swings", () => {
    const moving: Effect = {
      id: "moving",
      priority: 0,
      initialState: null,
      modifyConditions: (c) => ({ ...c, spinDegPerS: 20, swellMm: 32 }),
    };
    const { throws } = practise(createBot("human", 3, createRng("moving")), {
      seed: "moving",
      darts: 300,
      startScore: 501,
      board: NO_MODIFIERS,
      effects: createPipeline([moving]),
    });
    const board = createBoardGeometry();
    // A hundredth of a millimetre is rounded away, so a dart on a wire may differ.
    const wrong = throws.filter((t) => {
      const { ring, segment } = hitTest(t.landing, board);
      return !t.lost && (ring !== t.ring || segment !== t.segment);
    });
    expect(wrong.length).toBeLessThan(3);
  });

  it("marks the dart the clock took", () => {
    const { throws } = practice(200, 4500);
    const lost = throws.filter((t) => t.lost);
    expect(lost.length).toBeGreaterThan(0);
    for (const t of lost) expect(t).toMatchObject({ ring: "miss", segment: null });
  });

  it("refuses what isn't one, and says which line", () => {
    const [head = "", first = ""] = writeThrowLog(practice(1).throws).split("\n");
    const change = (over: object): string =>
      `${head}\n${JSON.stringify({ ...JSON.parse(first), ...over })}\n`;
    expect(() => readThrowLog("")).toThrow(RangeError);
    expect(() => readThrowLog(first)).toThrow("not a throw log");
    expect(() => readThrowLog(`${head}\n{`)).toThrow("line 2 isn't JSON");
    expect(() => readThrowLog(`${head}\n[]`)).toThrow("line 2 isn't an object");
    expect(() => readThrowLog(change({ aimMs: -1 }))).toThrow("line 2 has a bad aimMs");
    expect(() => readThrowLog(change({ landing: { x: 1 } }))).toThrow("bad landing");
    expect(() => readThrowLog(change({ ring: "triple" }))).toThrow("bad ring");
    expect(() => readThrowLog(change({ segment: "20" }))).toThrow("bad segment");
    expect(() => readThrowLog(change({ lost: 0 }))).toThrow("bad lost");
  });
});
