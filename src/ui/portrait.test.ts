import { describe, expect, it } from "vitest";
import { CAST, type Character, coloursOf } from "../core/content/cast";
import { type PortraitShape, portraitShapes } from "./portrait";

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
