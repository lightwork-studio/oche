import { checksum } from "../core/checksum";
import type { RunState } from "../core/run/run";
import type { SettingsStore, SummarySlot } from "../platform/settings";

/**
 * Which finished runs the player has seen the summary of, so that one they left before it, by closing the
 * game or quitting, still comes up, once (`run-scene.ts`).
 *
 * It is in the settings (`Settings.runSummary`, `Settings.dailySummary`), one for each save slot, and not in
 * the run's save or the profile: those would need a new version for it, and losing it costs no more than
 * seeing a summary again. Nothing is counted by it.
 */
export interface SeenSummaries {
  has(run: RunState): boolean;
  add(run: RunState): void;
}

/** The part of the settings store that keeps them. */
export type SummarySettings = Pick<SettingsStore, "get" | "sawSummary" | "flush">;

/**
 * What tells a finished run from the player's others: how it went. It leaves out the run's number, which
 * may still change once the profile can be read (`RunState.provisional`), and names each value, since a
 * loaded run may have its fields in another order.
 */
export function summaryKey(run: RunState): string {
  const { seed, gold, score, results } = run;
  const legs = results.map((r) => [r.leg, r.won, r.darts, r.scored, r.bestVisit, r.checkout]);
  return checksum(JSON.stringify([run.daily?.day ?? null, seed, gold, score, legs]));
}

/** The summaries seen of the runs in `slot`. Without `settings` only the page remembers them. */
export function seenSummaries(settings: SummarySettings | null, slot: SummarySlot): SeenSummaries {
  let last: string | null = null;
  const stored = (): string | null | undefined =>
    slot === "run" ? settings?.get().runSummary : settings?.get().dailySummary;
  return {
    has(run) {
      const key = summaryKey(run);
      return key === last || key === stored();
    },
    add(run) {
      last = summaryKey(run);
      settings?.sawSummary(slot, last);
      settings?.flush();
    },
  };
}
