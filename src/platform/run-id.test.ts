import { expect, it } from "vitest";
import { newRunId } from "./run-id";

it("gives every run an ID of its own: 32 digits of base 16", () => {
  const ids = Array.from({ length: 1000 }, newRunId);
  expect(new Set(ids).size).toBe(1000);
  for (const id of ids) expect(id).toMatch(/^[0-9a-f]{32}$/);
});
