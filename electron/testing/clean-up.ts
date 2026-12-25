/** One thing to clean up. */
type Step = () => unknown;

/**
 * Runs `use`, and then `rounds` of clean-up, one after the other and the steps of a round at once. A step that
 * fails keeps no other from running. The error is the first there was, so the clean-up never hides why a
 * test failed.
 */
export async function thenCleanUp(
  use: () => Promise<void>,
  rounds: readonly (() => readonly Step[])[],
): Promise<void> {
  const errors: unknown[] = [];
  for (const round of [() => [use], ...rounds]) {
    const ends = await Promise.allSettled(round().map(async (step) => step()));
    for (const end of ends) if (end.status === "rejected") errors.push(end.reason);
  }
  if (errors.length > 0) throw errors[0];
}
