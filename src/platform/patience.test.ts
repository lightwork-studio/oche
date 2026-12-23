import { describe, expect, it } from "vitest";
import { createPatience, PATIENCE_MS } from "./patience";

describe("the patience for a held file", () => {
  it("is gone for a while after a write waited in vain, not after one that had no time to wait", () => {
    let ms = 0;
    const patience = createPatience(() => ms);
    patience.tried(0, false);
    patience.tried("quick", false);
    expect(patience.haste()).toBeUndefined();
    patience.tried(40, false);
    expect(patience.haste()).toBe("quick");
    ms = PATIENCE_MS;
    expect(patience.haste()).toBeUndefined();
  });
});
