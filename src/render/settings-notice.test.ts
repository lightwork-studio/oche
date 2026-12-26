import { afterEach, describe, expect, it, vi } from "vitest";
import { memorySaveStorage } from "../platform/save-slot";
import {
  createSettingsStore,
  SETTINGS_FILE,
  SETTINGS_VERSION,
  type SettingsStore,
} from "../platform/settings";
import { createDailyGame } from "./daily-game";
import { withSettingsNotice } from "./settings-notice";

const settingsOf = (version: number): SettingsStore =>
  createSettingsStore({
    storage: memorySaveStorage({ [SETTINGS_FILE]: JSON.stringify({ version, volume: 11 }) }),
  });

const gameWith = (settings: SettingsStore, saves: Record<string, string> = {}) =>
  withSettingsNotice(createDailyGame("seed", { storage: memorySaveStorage(saves) }), settings);

describe("the notice about a newer game's settings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is on the title until the player dismisses it, and only for a newer game's", () => {
    const game = gameWith(settingsOf(SETTINGS_VERSION + 1));
    expect(game.hudRun()?.notice).toBe("settings-newer");
    game.dismissNotice?.();
    expect(game.hudRun()?.notice).toBeNull();
    expect(gameWith(settingsOf(SETTINGS_VERSION)).hudRun()?.notice).toBeNull();
  });

  it("comes up once in a page, however often the title is made anew", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const settings = settingsOf(SETTINGS_VERSION + 1);
    const page = { told: false };
    const title = (saves: Record<string, string> = {}) =>
      withSettingsNotice(
        createDailyGame("seed", { storage: memorySaveStorage(saves) }),
        settings,
        page,
      );
    // Something else came first, so the player hasn't been told.
    expect(title({ run: "damaged" }).hudRun()?.notice).toBe("unreadable");
    const told = title();
    expect(told.hudRun()?.notice).toBe("settings-newer");
    // It stays until they put it away, also from one frame to the next.
    expect(told.hudRun()?.notice).toBe("settings-newer");
    expect(title().hudRun()?.notice).toBeNull();
  });

  it("comes after what there is to say about the saves", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const game = gameWith(settingsOf(SETTINGS_VERSION + 1), { run: "damaged", daily: "damaged" });
    expect(game.hudRun()?.notice).toBe("unreadable");
    game.dismissNotice?.();
    expect(game.hudRun()?.notice).toBeNull();
    expect(game.hudRun()?.daily?.notice).toBe("unreadable");
    game.dismissNotice?.();
    expect(game.hudRun()?.notice).toBe("settings-newer");
    game.dismissNotice?.();
    expect(game.hudRun()?.notice).toBeNull();
  });
});
