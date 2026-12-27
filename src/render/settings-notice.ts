import type { SettingsStore } from "../platform/settings";
import type { RunGame } from "./run-scene";

/**
 * `game`, whose HUD also tells the player that their settings are a newer game's (`SettingsStore.newer`),
 * until they dismiss it. What there is to say about their saves comes first.
 */
export function withSettingsNotice<T extends Pick<RunGame, "hudRun" | "dismissNotice">>(
  game: T,
  settings: Pick<SettingsStore, "newer">,
): T {
  let dismissed = false;
  const own: Pick<RunGame, "hudRun" | "dismissNotice"> = {
    hudRun() {
      const run = game.hudRun();
      if (run === null || dismissed || !settings.newer()) return run;
      const saves = run.notice ?? run.daily?.notice ?? null;
      return saves === null ? { ...run, notice: "settings-newer" } : run;
    },
    dismissNotice() {
      if (own.hudRun()?.notice === "settings-newer") dismissed = true;
      else game.dismissNotice?.();
    },
  };
  return Object.create(game, Object.getOwnPropertyDescriptors(own)) as T;
}
