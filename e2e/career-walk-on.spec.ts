import type { Page } from "@playwright/test";
import {
  advance,
  drawFrame,
  expect,
  readState,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

/** The player's walk-on before a match on the big stage (`src/render/walk-on.ts`). */

async function open(page: Page): Promise<void> {
  await page.goto(scenarioUrl("career-walk-on", "world"));
  await waitForReady(page);
  await drawFrame(page);
}

const BULL = "One dart at the bull. The nearer one starts.";

test("walks on with a name and a nickname, and then the match begins by itself", async ({
  page,
}) => {
  await open(page);
  expect((await readState(page)).venue).toBe("stage-world");
  await advance(page, 2000);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on-name")).toHaveText("Ada Fernley");
  await expect(page.getByTestId("walk-on-nickname")).toHaveText("“The Chalk”");
  await expect(page.getByTestId("scoreboard")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toBeHidden();
  await advance(page, 3500);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
});

test("ends with one press, which throws nothing", async ({ page }) => {
  await open(page);
  await advance(page, 1200);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeVisible();
  await page.mouse.click(640, 360);
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
  await advance(page, 600);
  expect((await readState(page)).game?.darts).toHaveLength(0);
});

test("ends with a press that is no grip: pushing the mouse with it throws nothing", async ({
  page,
}) => {
  await page.addInitScript(
    (settings) => localStorage.setItem("oche.settings", settings),
    JSON.stringify({ version: 1, throwing: "flick" }),
  );
  await open(page);
  expect((await readState(page)).settings.throwing).toBe("flick");
  const from = { x: 0.5, y: 0.4 };
  /** Presses, waits, pushes up and lets go. */
  const push = async (atMs: number, waitMs: number): Promise<void> => {
    await sendInput(page, { type: "pointer-down", ...from, atMs });
    await advance(page, waitMs);
    for (let i = 1; i <= 12; i++) {
      const y = from.y - 0.02 * i;
      await sendInput(page, { type: "pointer-move", x: 0.5, y, atMs: atMs + waitMs + 10 * i });
    }
    await sendInput(page, { type: "pointer-up", x: 0.5, y: 0.16, atMs: atMs + waitMs + 120 });
    await advance(page, 700);
  };
  const thrown = async () => (await readState(page)).game?.darts.length;

  await advance(page, 1200);
  await push(10_000, 800);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  expect(await thrown()).toBe(0);
  // The next press is one.
  await push(20_000, 50);
  expect(await thrown()).toBe(1);
});

test("ends with the key the throw is on, as the line says, and not with a click", async ({
  page,
}) => {
  await page.addInitScript(
    (settings) => localStorage.setItem("oche.settings", settings),
    JSON.stringify({ version: 1, bindings: { throw: { hand: "KeyF" } } }),
  );
  await open(page);
  await advance(page, 1200);
  await drawFrame(page);
  await expect(page.getByTestId("help")).toHaveText("F to skip");
  await page.mouse.click(640, 360);
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeVisible();
  await page.keyboard.press("KeyF");
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
});

test("is left out with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
});
