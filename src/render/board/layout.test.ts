import { describe, expect, it } from "vitest";
import {
  type BoardGeometry,
  createBoardGeometry,
  NO_MODIFIERS,
  rotateBoard,
  STANDARD_ORDER,
  scaleRing,
  setSegmentOrder,
  setSegmentValue,
} from "../../core/board/geometry";
import { GAME_CONTENT } from "../../core/content/game";
import {
  boardBody,
  boardFaces,
  boardWires,
  formatSegmentValue,
  numberLabels,
  polarToBoard,
  WIRE_DIAMETER,
} from "./layout";

const regulation = createBoardGeometry();

describe("boardFaces", () => {
  it("covers a regulation board with two bulls and 20 patches in each of the four beds", () => {
    const faces = boardFaces(regulation);
    expect(faces).toHaveLength(2 + 4 * 20);
    expect(faces.filter((f) => f.band === "bull")).toEqual([
      expect.objectContaining({ inner: 0, outer: 6.35, startDeg: 0, endDeg: 360 }),
    ]);
    expect(faces.filter((f) => f.band === "outerBull")).toEqual([
      expect.objectContaining({ inner: 6.35, outer: 15.9, startDeg: 0, endDeg: 360 }),
    ]);
    const trebles = faces.filter((f) => f.band === "treble");
    expect(trebles.every((f) => f.inner === 99 && f.outer === 107)).toBe(true);
  });

  it("gives 20 at the top a dark single with red rings, and alternates clockwise", () => {
    const faces = boardFaces(regulation);
    const colourOf = (segment: number, band: string) =>
      faces.find((f) => f.segment === segment && f.band === band)?.colour;

    const top = faces.find((f) => f.band === "outerSingle" && f.startDeg === 351);
    expect(top?.segment).toBe(20);
    expect(colourOf(20, "innerSingle")).toBe("singleDark");
    expect(colourOf(20, "outerSingle")).toBe("singleDark");
    expect(colourOf(20, "treble")).toBe("ringRed");
    expect(colourOf(20, "double")).toBe("ringRed");
    expect(colourOf(1, "outerSingle")).toBe("singleLight");
    expect(colourOf(1, "treble")).toBe("ringGreen");
    expect(colourOf(5, "outerSingle")).toBe("singleLight");
    expect(colourOf(5, "double")).toBe("ringGreen");

    STANDARD_ORDER.forEach((segment, i) => {
      expect(colourOf(segment, "innerSingle")).toBe(i % 2 === 0 ? "singleDark" : "singleLight");
      expect(colourOf(segment, "double")).toBe(i % 2 === 0 ? "ringRed" : "ringGreen");
    });
    expect(faces.find((f) => f.band === "bull")?.colour).toBe("ringRed");
    expect(faces.find((f) => f.band === "outerBull")?.colour).toBe("ringGreen");
  });

  it("draws a modified ring at its modified radii", () => {
    const wide = boardFaces(createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 1.5)));
    const trebles = wide.filter((f) => f.band === "treble");
    expect(trebles).toHaveLength(20);
    for (const f of trebles) {
      expect(f.inner).toBe(97);
      expect(f.outer).toBe(109);
    }
    expect(wide.find((f) => f.band === "innerSingle")?.outer).toBe(97);
    expect(wide.find((f) => f.band === "outerSingle")?.inner).toBe(109);
  });

  it("skips empty bands", () => {
    let m = scaleRing(NO_MODIFIERS, "treble", 0);
    m = scaleRing(m, "bull", 0);
    const faces = boardFaces(createBoardGeometry(m));
    expect(faces.some((f) => f.band === "treble" || f.band === "bull")).toBe(false);
    expect(faces.some((f) => f.inner === f.outer)).toBe(false);
    expect(faces).toHaveLength(1 + 3 * 20);
  });

  it("keeps colours on positions and moves the patches with the rotation", () => {
    const m = rotateBoard(setSegmentOrder(NO_MODIFIERS, [...STANDARD_ORDER].reverse()), 9);
    const faces = boardFaces(createBoardGeometry(m));
    const first = faces.find((f) => f.band === "double" && f.segment === 5);
    expect(first).toMatchObject({ startDeg: 0, endDeg: 18, colour: "ringRed" });
    const second = faces.find((f) => f.band === "double" && f.segment === 12);
    expect(second).toMatchObject({ startDeg: 18, endDeg: 36, colour: "ringGreen" });
  });
});

describe("boardWires", () => {
  const radii = (geometry: BoardGeometry) => boardWires(geometry).circles.map((c) => c.radius);

  it("circles every scoring ring edge and runs a spoke along each segment edge", () => {
    const wires = boardWires(regulation);
    expect(radii(regulation)).toEqual([6.35, 15.9, 99, 107, 162, 170]);
    expect(wires.spokes).toHaveLength(20);
    expect(wires.spokes.map((s) => s.deg)).toEqual(regulation.segments.map((s) => s.startDeg));
    for (const spoke of wires.spokes) {
      expect(spoke).toMatchObject({ inner: 15.9, outer: 170 });
    }
  });

  it("follows modified rings and leaves no wire where a ring is gone", () => {
    const wide = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 1.5));
    expect(radii(wide)).toEqual([6.35, 15.9, 97, 109, 162, 170]);

    const noTreble = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0));
    expect(radii(noTreble)).toEqual([6.35, 15.9, 162, 170]);

    const noBulls = scaleRing(scaleRing(NO_MODIFIERS, "bull", 0), "outerBull", 0);
    const open = boardWires(createBoardGeometry(noBulls));
    expect(open.circles.map((c) => c.radius)).toEqual([99, 107, 162, 170]);
    expect(open.spokes[0]).toMatchObject({ inner: 0, outer: 170 });
  });

  it("draws the wires of a regulation board and of its wider rings at full thickness", () => {
    for (const factor of [0.8, 1, 1.5]) {
      const rings = (["treble", "double", "bull", "outerBull"] as const).reduce(
        (m, ring) => scaleRing(m, ring, factor),
        NO_MODIFIERS,
      );
      for (const { radius, thickness } of boardWires(createBoardGeometry(rings)).circles) {
        expect(thickness, `at ${radius}, ×${factor}`).toBeCloseTo(WIRE_DIAMETER, 9);
      }
    }
  });

  it("thins the wires of a narrow ring, so that the tide's leaves most of it in sight on every board", () => {
    const { narrow = 0 } = GAME_CONTENT.get("tide-table").effect.numbers;
    // Alone, and on the boards of the styles that narrow the rings themselves.
    for (const style of [1, 0.85, 0.8]) {
      for (const ring of ["treble", "double"] as const) {
        const geometry = createBoardGeometry(scaleRing(NO_MODIFIERS, ring, narrow * style));
        const { inner, outer } = geometry.rings[ring];
        const { circles } = boardWires(geometry);
        const own = circles.filter((c) => c.radius === inner || c.radius === outer);
        expect(own).toHaveLength(2);
        const covered = own.reduce((sum, c) => sum + c.thickness / 2, 0);
        // In millimetres: a regulation ring shows 6.6 of its 8.
        expect(outer - inner - covered, `${ring}, ×${style}`).toBeGreaterThan(1.5);
        expect(covered / (outer - inner), `${ring}, ×${style}`).toBeLessThan(1 / 3);
        // The others keep theirs.
        const others = circles.filter((c) => !own.includes(c));
        expect(others.map((c) => c.thickness)).toEqual(others.map(() => WIRE_DIAMETER));
      }
    }
  });
});

describe("numberLabels", () => {
  it("puts the regulation numbers clockwise from 20 at the top", () => {
    const labels = numberLabels(regulation);
    expect(labels.map((l) => l.text)).toEqual(STANDARD_ORDER.map(String));
    expect(labels[0]).toEqual({ text: "20", segment: 20, deg: 0 });
    expect(labels[5]).toEqual({ text: "6", segment: 6, deg: 90 });
    expect(labels[10]).toEqual({ text: "3", segment: 3, deg: 180 });
    expect(labels[15]).toEqual({ text: "11", segment: 11, deg: 270 });
  });

  it("follows a modified order, rotation and values", () => {
    let m = setSegmentOrder(NO_MODIFIERS, [...STANDARD_ORDER].reverse());
    m = rotateBoard(m, 36);
    m = setSegmentValue(m, 5, 50);
    m = setSegmentValue(m, 12, 2.5);
    const labels = numberLabels(createBoardGeometry(m));
    expect(labels[0]).toEqual({ text: "50", segment: 5, deg: 36 });
    expect(labels[1]).toEqual({ text: "2.5", segment: 12, deg: 54 });
    expect(labels[19]).toEqual({ text: "20", segment: 20, deg: 18 });
  });
});

describe("formatSegmentValue", () => {
  it("prints whole numbers as they are and rounds others to two decimals", () => {
    expect(formatSegmentValue(20)).toBe("20");
    expect(formatSegmentValue(0)).toBe("0");
    expect(formatSegmentValue(-3)).toBe("-3");
    expect(formatSegmentValue(1.5)).toBe("1.5");
    expect(formatSegmentValue(10 / 3)).toBe("3.33");
  });
});

describe("boardBody", () => {
  it("sizes a regulation board to 452 mm with the numbers outside the double", () => {
    expect(boardBody(regulation)).toEqual({ numberRadius: 194, numberHeight: 24, radius: 226 });
  });

  it("moves the numbers out when the double grows past the regulation edge", () => {
    const wide = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 3));
    const body = boardBody(wide);
    expect(wide.radius).toBe(178);
    expect(body.numberRadius - body.numberHeight / 2).toBeGreaterThan(wide.radius);
    expect(boardBody(createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 0.5)))).toEqual(
      boardBody(regulation),
    );
  });
});

describe("polarToBoard", () => {
  it("measures angles clockwise from the top with +y up", () => {
    const close = (p: { x: number; y: number }, x: number, y: number) => {
      expect(p.x).toBeCloseTo(x, 9);
      expect(p.y).toBeCloseTo(y, 9);
    };
    close(polarToBoard(10, 0), 0, 10);
    close(polarToBoard(10, 90), 10, 0);
    close(polarToBoard(10, 180), 0, -10);
    close(polarToBoard(10, 270), -10, 0);
  });
});
