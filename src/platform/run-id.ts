/** A new run's ID (`RunState.id`): 128 random bits, so no two runs ever have the same, on any PC. */
export function newRunId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
