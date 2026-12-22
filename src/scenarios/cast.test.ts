import { describe, expect, it } from "vitest";
import { CAST } from "../core/content/cast";
import { galleryGrid } from "./cast";

describe("the cast-gallery scenario", () => {
  it("fits the whole cast in the shot's window, and a cast of 24 or more too", () => {
    for (const count of [CAST.size, 1, 15, 16, 24, 25, 30, 40]) {
      const { columns, size } = galleryGrid(count);
      const rows = Math.ceil(count / columns);
      expect(columns * size + (columns - 1) * 44, `${count}: width`).toBeLessThanOrEqual(1280);
      // Each with its name under it, 23 high.
      expect(rows * (size + 23) + (rows - 1) * 14, `${count}: height`).toBeLessThanOrEqual(720);
      // Never smaller than on an opponent card.
      expect(size, `${count}: size`).toBeGreaterThanOrEqual(84);
    }
    expect(galleryGrid(15)).toEqual({ columns: 5, size: 176 });
  });
});
