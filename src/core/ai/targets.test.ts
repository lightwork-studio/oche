import { describe, expect, it } from "vitest";
import {
  createBoardGeometry,
  NO_MODIFIERS,
  rotateBoard,
  STANDARD_ORDER,
  scaleRing,
  setSegmentOrder,
  setSegmentValue,
} from "../board/geometry";
import { hitTest } from "../board/hit-test";
import { boardTargets } from "./targets";

describe("boardTargets", () => {
  it("lists the 62 beds of the regulation board, each aimed at its own middle", () => {
    const board = createBoardGeometry();
    const targets = boardTargets(board);
    expect(targets).toHaveLength(62);
    expect(targets.map((t) => t.label).slice(0, 3)).toEqual(["T20", "T1", "T18"]);
    expect(targets.slice(-2).map((t) => t.label)).toEqual(["25", "Bull"]);
    targets.forEach((t, i) => {
      expect(t.index).toBe(i);
      expect(hitTest(t.aim, board)).toEqual(t.hit);
    });
    const t20 = targets.find((t) => t.label === "T20");
    expect(t20?.aim.x).toBeCloseTo(0, 9);
    expect(t20?.aim.y).toBeCloseTo(103, 9);
    expect(t20?.hit).toEqual({ ring: "treble", segment: 20, score: 60 });
    // The outer single bed is the larger one.
    expect(targets.find((t) => t.label === "S20")?.aim.y).toBeCloseTo(134.5, 9);
  });

  it("follows modified values, order, rotation and ring widths", () => {
    let m = setSegmentValue(NO_MODIFIERS, 20, 2.5);
    m = setSegmentOrder(m, [...STANDARD_ORDER].reverse());
    m = rotateBoard(m, -47);
    m = scaleRing(m, "double", 1.5);
    const board = createBoardGeometry(m);
    const targets = boardTargets(board);
    expect(targets).toHaveLength(62);
    for (const t of targets) expect(hitTest(t.aim, board)).toEqual(t.hit);
    expect(targets.find((t) => t.label === "T20")?.hit.score).toBe(7.5);
  });

  it("leaves out rings removed by a scale of 0", () => {
    let m = scaleRing(NO_MODIFIERS, "treble", 0);
    m = scaleRing(m, "bull", 0);
    const board = createBoardGeometry(m);
    const targets = boardTargets(board);
    expect(targets).toHaveLength(41);
    expect(targets.some((t) => t.bed === "treble" || t.bed === "bull")).toBe(false);
    for (const t of targets) expect(hitTest(t.aim, board)).toEqual(t.hit);
  });
});
