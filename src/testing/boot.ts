import { startApp } from "../app";
import type { ClockMode } from "../render/loop";
import type { SceneFactory } from "../render/view";
import { findScenario, scenarios } from "../scenarios/registry";
import { FONT_LIMIT_MS, loadUiFonts } from "../ui/fonts";
import { createTestHook } from "./hook";
import { parseLaunchParams } from "./launch";

export interface TestBootOptions {
  readonly root: HTMLElement;
  /** `location.search`. */
  readonly search: string;
  /** What starts when the URL names no scenario. */
  readonly game: SceneFactory;
  readonly clock: ClockMode;
}

/**
 * Starts a dev or test build: installs `window.__oche`, starts the scenario the URL names (or the
 * game), and marks the hook ready once its assets have loaded and a frame with them is on screen.
 */
export async function bootWithTestHook(options: TestBootOptions): Promise<void> {
  const launch = parseLaunchParams(options.search);
  const controller = createTestHook(launch);
  window.__oche = controller.hook;

  try {
    let scene = options.game;
    if (launch.scenario !== null) {
      const scenario = findScenario(launch.scenario);
      if (!scenario) {
        const known = scenarios.map((s) => s.name).join(", ");
        throw new Error(`unknown scenario "${launch.scenario}" (known: ${known})`);
      }
      scene = await scenario.load();
    }
    // The HUD first lays out with its own fonts, as in the game. With the clock frozen there is no
    // time limit: a page that started without a slow font would draw other pixels than the next.
    await loadUiFonts(document.fonts, options.clock === "manual" ? null : FONT_LIMIT_MS);
    const app = startApp(options.root, scene, { seed: launch.seed, clock: options.clock });
    controller.attach(app);
    // Wait for the scene's assets and the fonts, which also redraws the frame with them. Two
    // animation frames then make sure that frame has reached the screen.
    await app.ready;
    await nextFrame();
    await nextFrame();
    controller.markReady();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    controller.fail(message);
    showError(options.root, message);
    console.error(`oche: ${message}`);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function showError(root: HTMLElement, message: string): void {
  const box = document.createElement("pre");
  box.dataset.testid = "boot-error";
  box.style.cssText = "margin:2rem;color:#ffb4a8;font:16px/1.4 monospace;white-space:pre-wrap";
  box.textContent = message;
  root.replaceChildren(box);
}
