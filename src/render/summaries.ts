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
export type SummarySettings = Pick<SettingsStore, "get" | "sawSummary" | "refresh" | "flush">;

/**
 * What tells a finished run from the player's others: its ID, which never changes, as the eight digits the
 * settings have room for. Before the runs had IDs it was another key, so a summary seen then comes up once more.
 */
export function summaryKey(run: Pick<RunState, "id">): string {
  return checksum(run.id);
}

/** The summaries seen of the runs in `slot`. Without `settings` only the page remembers them. */
export function seenSummaries(settings: SummarySettings | null, slot: SummarySlot): SeenSummaries {
  let last: string | null = null;
  const stored = (): string | null | undefined =>
    slot === "run" ? settings?.get().runSummary : settings?.get().dailySummary;
  return {
    has(run) {
      const key = summaryKey(run);
      // It may have been in another tab.
      if (key !== last && key !== stored()) settings?.refresh();
      return key === last || key === stored();
    },
    add(run) {
      last = summaryKey(run);
      settings?.sawSummary(slot, last);
      settings?.flush();
    },
  };
}
