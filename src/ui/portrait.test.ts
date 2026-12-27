import { describe, expect, it } from "vitest";
import {
  type Beard,
  CAST,
  type Character,
  coloursOf,
  type Hair,
  type Look,
} from "../core/content/cast";
import { type Face, HAIRS, HEADS, lookOf, MOUTHS, SKINS } from "./career/face";
import { type PortraitShape, portraitShapes } from "./portrait";
import { INK, LIPS, oval } from "./portrait-ink";
import { EDGE, halfAt, pointsOf } from "./portrait-outline";

const EVERYONE = [...CAST.values()];

/** Every two of the cast, once. */
const PAIRS = EVERYONE.flatMap((a, i) => EVERYONE.slice(i + 1).map((b) => [a, b] as const));

const drawing = (c: Character, layer: PortraitShape["layer"]): string =>
  JSON.stringify(
    portraitShapes(c.look)
      .filter((s) => s.layer === layer)
      .map((s) => s.d),
  );

describe("the portraits", () => {
  it("are drawn from the look alone, the same every time", () => {
    for (const { look } of EVERYONE) expect(portraitShapes(look)).toEqual(portraitShapes(look));
  });

  it("differ between any two of the cast in silhouette, expression and palette, each on its own", () => {
    expect(PAIRS).toHaveLength((CAST.size * (CAST.size - 1)) / 2);
    for (const [a, b] of PAIRS) {
      const who = `${a.id} and ${b.id}`;
      expect(drawing(a, "body"), `${who}: body`).not.toBe(drawing(b, "body"));
      expect(drawing(a, "face"), `${who}: face`).not.toBe(drawing(b, "face"));
      expect(coloursOf(a.look), `${who}: colours`).not.toEqual(coloursOf(b.look));
      // The brows, eyes and mouth, whatever head they sit on.
      const mood = ({ look }: Character) => [look.brows, look.eyes, look.mouth].join();
      expect(mood(a), `${who}: expression`).not.toBe(mood(b));
    }
  });

  it("are plain paths in known colours, back to front, and cheap to draw", () => {
    for (const { id, look } of EVERYONE) {
      const shapes = portraitShapes(look);
      expect(shapes[0], id).toMatchObject({ layer: "backdrop", fill: look.backdrop.colour });
      expect(shapes.length, id).toBeLessThan(60);
      for (const shape of shapes) {
        expect(shape.d, id).toMatch(/^M[-\d.MLHVQTAZ ]+$/);
        expect(shape.d, id).not.toContain("NaN");
        for (const colour of [shape.fill, shape.stroke]) {
          if (colour !== null) expect(colour, id).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
        }
        // Something to see: a fill or a line.
        expect(shape.fill !== null || (shape.stroke !== null && shape.width > 0), id).toBe(true);
      }
    }
  });
});

const somebody = (face: Partial<Face>): Look =>
  lookOf(
    {
      head: "round",
      build: "broad",
      skin: "fair",
      hair: "crop",
      hairColour: "brown",
      brows: "level",
      eyes: "dots",
      nose: "straight",
      mouth: "smile",
      beard: "none",
      glasses: "none",
      ...face,
    },
    "ENG",
    "#28455e",
  );
const keys = <T extends object>(of: T) => Object.keys(of) as (keyof T)[];
/** The outline of a look's head: the first thing in the colour of the skin that has no line. */
const outlineOf = (look: Look): string =>
  portraitShapes(look).find(({ fill, stroke }) => fill === look.skin && stroke === null)?.d ?? "";
/** Where the outline of a shape crosses a height, or the middle where it doesn't. */
const crossings = (d: string, y: number): readonly number[] => {
  const points = pointsOf(d);
  return points.flatMap(([x1, y1], i) => {
    const [x0, y0] = points[(i || points.length) - 1] ?? [x1, y1];
    return y0 > y === y1 > y ? [60] : [x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)];
  });
};
/** What is painted on the skin so that it shows through. */
const shades = (look: Look): readonly string[] =>
  portraitShapes(look)
    .filter(({ fill }) => /^#.{6}(5c|8c)$/.test(fill ?? ""))
    .map(({ d }) => d);

describe("a head's outline", () => {
  it("is as wide as it is drawn", () => {
    expect(halfAt(oval(60, 60, 24, 27), 60)).toBeCloseTo(24, 1);
    expect(halfAt(oval(60, 60, 30, 20), 72)).toBeCloseTo(24, 0);
    expect(halfAt("M40 40H80V80H40Z", 60)).toBe(20);
    expect(halfAt("M60 40L80 80H40Z", 60)).toBe(10);
    // A `T` goes on the way the curve before it came in.
    expect(halfAt("M40 60Q40 40 60 40T80 60V80H40Z", 60)).toBe(20);
    expect(halfAt("M40 40H80V80H40Z", 90)).toBe(0);
  });

  it.each(keys(HEADS))("keeps stubble and short sides inside a %s head", (head) => {
    for (const face of [{ beard: "stubble" }, { hair: "fade" }] as const) {
      const look = somebody({ head, ...face });
      const outline = outlineOf(look);
      const painted = shades(look);
      expect(painted).toHaveLength(1);
      const points = painted.flatMap((d) => [...pointsOf(d)]);
      for (const [x, y] of points) {
        const room = halfAt(outline, y) - Math.abs(x - 60);
        expect(room, `${Object.values(face)[0]} at ${x} ${y}`).toBeGreaterThan(EDGE - 0.1);
      }
      // And it goes all the way to the ink beside it.
      const height = "beard" in face ? 66 : 50;
      expect(halfAt(painted[0] ?? "", height)).toBeGreaterThan(halfAt(outline, height) - EDGE - 1);
    }
  });

  it.each(keys(HEADS))("has a beard along the jaw of a %s head, and no skin outside it", (head) => {
    const look = somebody({ head, beard: "strap", hair: "bald" });
    const [outline, colour] = [outlineOf(look), look.beard?.colour];
    const beard = portraitShapes(look).find(({ fill }) => fill === colour)?.d ?? "";
    const chin = Math.max(...pointsOf(outline).map(([, y]) => y));
    for (let y = 58; y < chin - 1; y++) {
      expect(halfAt(beard, y), `at ${y}`).toBeGreaterThan(halfAt(outline, y) - 1);
    }
  });
});

describe("hair", () => {
  const styles = keys(HAIRS);
  /** Hair that ends at the temples. */
  const short = [
    ...["crop", "buzz", "parted", "fringe", "spikes", "fade", "afro", "bun", "topknot"],
    ...["receding", "braid", "ponytail"],
  ];
  /** What is drawn over the head: the shapes in a colour of the hair, without the brows. */
  const over = (look: Look): readonly string[] => {
    const shapes = portraitShapes(look);
    return shapes
      .slice(shapes.map(({ layer }) => layer).lastIndexOf("face") + 1)
      .filter(({ fill }) => fill?.startsWith(look.hair.colour))
      .map(({ d }) => d);
  };
  const isIn = (d: string, x: number, y: number): boolean => {
    let inside = false;
    for (const part of d.split(/(?=M)/)) {
      const points = pointsOf(part);
      points.forEach(([x1, y1], i) => {
        const [x0, y0] = points[(i || points.length) - 1] ?? [x1, y1];
        if (y0 > y !== y1 > y && x < x0 + ((x1 - x0) * (y - y0)) / (y1 - y0)) inside = !inside;
      });
    }
    return inside;
  };

  it.each(keys(HEADS))("covers the top of a %s head, whatever the style", (head) => {
    for (const hair of styles.filter((style) => !["bald", "sides", "receding"].includes(style))) {
      const look = somebody({ head, hair });
      const [outline, drawn] = [outlineOf(look), over(look)];
      const top = Math.min(...pointsOf(outline).map(([, y]) => y));
      for (let x = 50.3; x < 70; x += 1.7) {
        // Down from over the head to the first point in it, under the ink of its outline.
        let y = top;
        while (halfAt(outline, y) < Math.abs(x - 60)) y += 0.25;
        expect(
          drawn.some((d) => isIn(d, x, y + 1.9)),
          `${hair} at ${x} ${y}`,
        ).toBe(true);
      }
    }
  });

  it.each(keys(HEADS))("leaves no bare band beside it on a %s head", (head) => {
    // Shaved at the sides, or gone from there.
    const bare: readonly Hair[] = ["bald", "sides", "receding", "fade", "topknot"];
    for (const hair of styles.filter((style) => !bare.includes(style))) {
      const look = somebody({ head, hair });
      const [outline, drawn] = [outlineOf(look), over(look)];
      for (let y = 42; y <= 51; y += 3) {
        const xs = drawn.flatMap((d) => crossings(d, y));
        const least = halfAt(outline, y) - 1.8;
        expect(60 - Math.min(...xs), `${hair}, left at ${y}`).toBeGreaterThan(least);
        // A quiff stands up on that side.
        if (hair === "quiff") continue;
        expect(Math.max(...xs) - 60, `${hair}, right at ${y}`).toBeGreaterThan(least);
      }
    }
  });

  it.each(keys(HEADS))("ends at the temples of a %s head where it is short", (head) => {
    for (const hair of short as Hair[]) {
      const look = somebody({ head, hair });
      const [outline, drawn] = [outlineOf(look), over(look)];
      for (let y = 48; y <= 54; y += 2) {
        const side = Math.max(...drawn.map((d) => 60 - Math.min(...crossings(d, y))));
        if (side <= 0) continue;
        const head = halfAt(outline, y);
        expect(side, `${hair} at ${y}`).toBeLessThan(head + 5);
      }
    }
  });
});

describe("a mouth", () => {
  it.each(keys(HEADS))("stays inside a %s head, however wide it is open", (head) => {
    for (const mouth of keys(MOUTHS)) {
      const look = somebody({ head, mouth, hair: "bald", eyes: "dots", brows: "level" });
      const without = somebody({ head, mouth: "calm", hair: "bald", eyes: "dots", brows: "level" });
      const others = new Set(portraitShapes(without).map(({ d }) => d));
      const drawn = portraitShapes(look).filter(({ d }) => mouth === "calm" || !others.has(d));
      const outline = outlineOf(look);
      for (const { d, layer } of drawn) {
        if (layer !== "face") continue;
        for (const [x, y] of pointsOf(d).filter(([, at]) => at > 72)) {
          // With half of its own line and half of the head's between them.
          expect(halfAt(outline, y) - Math.abs(x - 60), `${mouth} at ${x} ${y}`).toBeGreaterThan(
            2.5,
          );
        }
      }
    }
  });
});

describe("a full beard", () => {
  const drawn = (look: Look, layer: PortraitShape["layer"]) =>
    portraitShapes(look).filter((shape) => shape.layer === layer);

  it.each(["full", "great"] as const satisfies readonly Beard[])(
    "leaves a career's face its own mouth: %s",
    (beard) => {
      for (const mouth of keys(MOUTHS)) {
        const [shaved, bearded] = [somebody({ mouth }), somebody({ mouth, beard })];
        expect(drawn(bearded, "face"), mouth).toEqual(drawn(shaved, "face"));
        expect(drawn(bearded, "body").some(({ fill }) => fill === LIPS)).toBe(false);
        // On skin: the last thing before the face is the room for it.
        expect(drawn(bearded, "body").filter(({ fill }) => fill === bearded.skin)).toHaveLength(
          drawn(shaved, "body").filter(({ fill }) => fill === shaved.skin).length + 1,
        );
      }
    },
  );

  it("lets it be seen under a big moustache", () => {
    const [own, cast] = [true, false].map((fitted) => {
      const look = { ...somebody({ beard: "walrus", hair: "bald" }), fitted };
      const d = portraitShapes(look).find(({ fill }) => fill === look.beard?.colour)?.d ?? "";
      const middle = pointsOf(d).filter(([x]) => Math.abs(x - 60) < 7);
      return Math.max(...middle.map(([, y]) => y));
    });
    // The mouths are drawn from 74 down to 88, their middle around 78.
    expect(own).toBeLessThan(76);
    expect(cast).toBeGreaterThan(79);
  });

  it("has the mouth that comes with it on one of the cast", () => {
    const { fitted: _, ...look } = somebody({ beard: "full" });
    expect(drawn(look, "body").some(({ fill }) => fill === LIPS)).toBe(true);
    expect(drawn(look, "face").length).toBeLessThan(
      drawn(somebody({ beard: "full" }), "face").length,
    );
    for (const { look: one } of EVERYONE) expect(one.fitted).toBeUndefined();
  });
});

describe("the light on the darkest skins", () => {
  const light = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
      const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string): number => {
    const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
    return (high + 0.05) / (low + 0.05);
  };

  it.each(["brown", "deep"] as const)("is a thin edge, and little lighter than %s skin", (skin) => {
    const { glow } = SKINS[skin];
    const shapes = portraitShapes(somebody({ skin, mouth: "flat" }));
    const edges = shapes.flatMap((shape, i) =>
      shape.stroke === glow && shapes[i + 1]?.d === shape.d ? [[shape, shapes[i + 1]]] : [],
    );
    expect(edges.length).toBeGreaterThan(2);
    for (const [edge, ink] of edges) {
      expect((edge?.width ?? 0) - (ink?.width ?? 0)).toBeLessThanOrEqual(1.5);
    }
    expect(contrast(glow, SKINS[skin].skin)).toBeLessThan(1.6);
    // Still enough to find the ink by.
    expect(contrast(glow, INK)).toBeGreaterThan(2.4);
  });
});
