import type { Locator, Page } from "@playwright/test";
import { SCREEN_GUARD_MS } from "../src/render/run-scene";
import { advance, expect } from "./support";

/** The career's code, which the title loads. */
export const SCRIPT = /\/assets\/saved-career-.*\.js$/;

/** Holds the career's script back until the test lets it go, or has it fail. */
export async function holdScript(page: Page) {
  let asked = 0;
  let decide = (_: "go" | "fail"): void => {};
  let verdict = new Promise<"go" | "fail">((resolve) => {
    decide = resolve;
  });
  await page.route(SCRIPT, async (route) => {
    asked++;
    if ((await verdict) === "go") await route.continue();
    else await route.abort();
  });
  return {
    asked: () => asked,
    end(how: "go" | "fail") {
      decide(how);
      verdict = new Promise((resolve) => {
        decide = resolve;
      });
    },
  };
}

/**
 * Lets the player see what has come up in the career, such as a result or a question. Until then it takes no
 * press, which may have been meant for what was there before. `up` is its test ID, or "hud" for whatever is
 * there: it can come up later than the press before it, and the time only counts from the first frame after that.
 */
export async function lookAt(page: Page, up: string): Promise<void> {
  await expect(page.getByTestId(up)).toBeVisible();
  await page.evaluate(async (ms) => {
    // The page may be made in the first of the two frames.
    for (let i = 0; i < 2; i++) {
      window.__oche?.advance(0);
      // If a frame was drawn just now, that one waits for the next.
      await new Promise((r) => requestAnimationFrame(r));
    }
    window.__oche?.advance(ms);
    // Its frame may still be to come. What a press brings up now must not count as seen in that one.
    await new Promise((r) => requestAnimationFrame(r));
  }, SCREEN_GUARD_MS + 40);
}

/** Presses something in the career as a player does who looks first: not before it takes a press. */
export async function pressOn(what: Locator): Promise<void> {
  const page = what.page();
  await expect(what).toBeVisible();
  if ((await page.locator('.career[data-unread="true"]').count()) > 0) await lookAt(page, "hud");
  await what.click();
}

/**
 * Goes to the career from the title. Its script may still be on its way, and time stands still in a test: the
 * career only takes the title's place once time goes by after that. Then it takes no press for a moment.
 */
export async function openCareer(page: Page): Promise<void> {
  await page.getByTestId("open-career").click();
  await expect(page.getByTestId("open-career-line")).not.toHaveText("One moment…", {
    timeout: 30_000,
  });
  await advance(page, 20);
  await lookAt(page, "hud");
}
