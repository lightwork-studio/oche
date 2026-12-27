import type { SettingsStore } from "../platform/settings";
import type { RunGame } from "./run-scene";

/** Whether the page has told the player already. A title that is made anew says it no more. */
export interface SettingsTold {
  told: boolean;
}

/**
 * `game`, whose HUD also tells the player that their settings are a newer game's (`SettingsStore.newer`),
 * until they dismiss it. What there is to say about their saves comes first. With `page`, it only does so if
 * no game with the same `page` has shown it.
 */
export function withSettingsNotice<T extends Pick<RunGame, "hudRun" | "dismissNotice">>(
  game: T,
  settings: Pick<SettingsStore, "newer">,
  page: SettingsTold = { told: false },
): T {
  let dismissed = page.told;
  const own: Pick<RunGame, "hudRun" | "dismissNotice"> = {
    hudRun() {
      const run = game.hudRun();
      if (run === null || dismissed || !settings.newer()) return run;
      const saves = run.notice ?? run.daily?.notice ?? null;
      if (saves !== null) return run;
      page.told = true;
      return { ...run, notice: "settings-newer" };
    },
    dismissNotice() {
      if (own.hudRun()?.notice === "settings-newer") dismissed = true;
      else game.dismissNotice?.();
    },
  };
  return Object.create(game, Object.getOwnPropertyDescriptors(own)) as T;
}
