import { launchApp, startApp } from "./app";
import { createRunScene } from "./render/run-scene";
import { bootWithTestHook } from "./testing/boot";
import { loadUiFonts } from "./ui/fonts";
import { GAME_NAME } from "./ui/game-name";
import { showStartupError } from "./ui/startup-error";

document.title = GAME_NAME;

const root = document.getElementById("app");
if (!root) {
  throw new Error("missing #app root element");
}

// The game opens on its title. A new run the player starts without typing a seed takes the
// page's seed: random for players, and the URL's (`?seed=`) in dev and test builds.
const game = createRunScene();

// Vite replaces these with constants, so the production build drops the test hook, the
// scenarios and everything only they import. e2e/production.spec.ts checks the bundle for it.
if (import.meta.env.DEV || import.meta.env.MODE === "test") {
  void bootWithTestHook({
    root,
    search: window.location.search,
    game,
    // Test builds freeze time so screenshots and e2e runs repeat exactly.
    clock: import.meta.env.MODE === "test" ? "manual" : "realtime",
  });
} else {
  // The UI kit's fonts load first, so the HUD doesn't lay out or draw in a fallback font. A font
  // that fails, or takes longer than a few seconds, doesn't hold the game up.
  void loadUiFonts(document.fonts).then(() =>
    launchApp(
      () => startApp(root, game, { seed: randomSeed(), clock: "realtime" }),
      (message) => {
        console.error(`oche: ${message}`);
        showStartupError(root, message);
      },
    ),
  );
}

function randomSeed(): string {
  return Math.floor(Math.random() * 2 ** 32).toString(36);
}
