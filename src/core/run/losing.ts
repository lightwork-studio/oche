import type { RunSession } from "./session";

/** Loses the leg at the oche on purpose, for tests: every dart goes past the board. */
export function loseLeg(session: RunSession): void {
  const wide = { aim: { x: 900, y: 0 }, breathe: false, throw: true };
  for (let i = 0; i < 60_000 && !session.between; i++) session.step(wide, 1000 / 60);
  if (!session.between || session.run.results.at(-1)?.won !== false) {
    throw new Error("the leg wasn't lost");
  }
}
