import type { Page } from "@playwright/test";
import { HAZARD_CONTENT } from "../src/core/content/hazards";
import type { TestState } from "../src/testing/hook";
import { drawNothing } from "./gpu-work";
import {
  advance,
  coveredHud,
  coveredNotes,
  drawFrame,
  expect,
  pickStyle,
  readState,
  resizeTo,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

const STEP_MS = 1000 / 60;

type Playing = TestState & {
  game: NonNullable<TestState["game"]>;
  show: NonNullable<TestState["show"]>;
};

async function readPlay(page: Page): Promise<Playing> {
  const state = await readState(page);
  if (state.game === null || state.show === null) throw new Error("the page shows no game");
  return state as Playing;
}

/** Clicks at a board point, and takes the one step in which the game sees the click. */
async function throwAt(page: Page, point: { x: number; y: number }): Promise<void> {
  const at = await page.evaluate((p) => {
    if (!window.__oche) throw new Error("no test hook on this page");
    return window.__oche.boardToViewport(p);
  }, point);
  await sendInput(page, { type: "pointer-move", ...at });
  await sendInput(page, { type: "pointer-down", ...at });
  await sendInput(page, { type: "pointer-up", ...at });
  await advance(page, STEP_MS);
}

/** The HUD's parts that the hand's footprint could reach into, by test ID. */
const HUD_PARTS = [
  "scoreboard",
  "visit",
  "economy",
  "rival",
  "turn",
  "run-bar",
  "controls-hint",
  "settings-button",
];

/** Counts the shader programs the page links, from its next load on. */
async function countPrograms(page: Page): Promise<() => Promise<number>> {
  await page.addInitScript(() => {
    const counted = window as unknown as { programs: number };
    counted.programs = 0;
    const { prototype } = WebGL2RenderingContext;
    const link = prototype.linkProgram;
    prototype.linkProgram = function (program) {
      counted.programs++;
      link.call(this, program);
    };
  });
  return () => page.evaluate(() => (window as unknown as { programs: number }).programs);
}

/** The middle of the inner 6: a single, so no hit-stop holds the next throw up. */
const SINGLE_6 = { x: 57, y: 0 };
/** How long a dart flies, in whole steps. */
const FLIGHT_MS = 16 * STEP_MS;

test.describe("the player's hand", () => {
  test("lets go on the step of the click, also while it fetches a dart, and compiles nothing", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    // Any shader that comes with the first throw stalls it.
    const programs = await countPrograms(page);
    await page.goto(scenarioUrl("run-start", "hand"));
    await waitForReady(page);
    const atStart = await programs();
    expect(atStart).toBeGreaterThan(0);

    await advance(page, 900);
    expect((await readPlay(page)).show).toMatchObject({ hand: "ready", dartInHand: true });
    await throwAt(page, SINGLE_6);
    const thrown = await readPlay(page);
    expect(thrown.game.phase).toBe("flight");
    expect(thrown.game.darts).toHaveLength(1);
    expect(thrown.show).toEqual({ hand: "throw", dartInHand: false, landings: [] });

    // It lands on time, whatever the hand does, and leaves the mark of the ring it hit.
    await advance(page, FLIGHT_MS);
    const landed = await readPlay(page);
    expect(landed.game.phase).toBe("aiming");
    expect(landed.game.darts[0]?.ring).toBe("single");
    expect(landed.show.landings.map((l) => l.ring)).toEqual([landed.game.darts[0]?.ring]);
    // The hand is still on its way back with the next dart, and a click throws at once.
    expect(landed.show.hand).toBe("ready");
    await throwAt(page, SINGLE_6);
    const again = await readPlay(page);
    expect(again.game.phase).toBe("flight");
    expect(again.game.darts).toHaveLength(2);
    expect(again.show.hand).toBe("throw");

    await advance(page, FLIGHT_MS);
    await advance(page, 400);
    expect((await readPlay(page)).show.dartInHand).toBe(true);
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "1");
    expect(await programs(), "shaders linked after the first frame").toBe(atStart);
  });

  test("compiles nothing for the first throw in another room either", async ({ page }) => {
    // The new room can take a software GPU a while to draw for the first time.
    test.setTimeout(120_000);
    const programs = await countPrograms(page);
    // A run lost at the Harbour Bar, on its summary. The next one starts in the Back Room.
    await page.goto(scenarioUrl("run-summary", "1"));
    await waitForReady(page);
    expect((await readState(page)).venue).toBe("harbour-bar");
    await advance(page, 400);
    await page.getByTestId("summary-new-run").click();
    await pickStyle(page);
    await advance(page, 100);
    await expect
      .poll(async () => (await readState(page)).venue, { timeout: 30_000 })
      .toBe("back-room");
    await drawFrame(page);
    const atStart = await programs();
    expect(atStart).toBeGreaterThan(0);

    await advance(page, 900);
    await throwAt(page, SINGLE_6);
    // Drawn letting go, with the trail out, and with the mark of the landing.
    await drawFrame(page);
    await advance(page, FLIGHT_MS / 2);
    expect((await readPlay(page)).game.phase).toBe("flight");
    await drawFrame(page);
    await advance(page, FLIGHT_MS / 2);
    expect((await readPlay(page)).show.landings.map((l) => l.ring)).toEqual(["single"]);
    await drawFrame(page);
    expect(await programs(), "shaders linked after the first frame in the room").toBe(atStart);
  });

  test("leaves no mark or callout on the board of a new run started right after a dart", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto(scenarioUrl("run-start", "hand"));
    await waitForReady(page);
    await advance(page, 600);
    // The bull's mark lasts the longest, so it is still there when the new run starts.
    await throwAt(page, { x: 0, y: 0 });
    for (let i = 0; i < 60 && (await readPlay(page)).show.landings.length === 0; i++) {
      await advance(page, STEP_MS);
    }
    const [mark] = (await readPlay(page)).show.landings;
    expect(mark?.ring).toBe("bull");
    await page.keyboard.press("Escape");
    await advance(page, STEP_MS);
    for (const button of ["quit-to-menu", "new-run"]) {
      await page.getByTestId(button).click();
      // Past the guard of the screen that has just come up.
      await advance(page, 310);
    }
    await page.getByTestId("confirm-new-run").click();
    await pickStyle(page);
    await advance(page, 2 * STEP_MS);
    const { run, show } = await readPlay(page);
    expect(run).toMatchObject({ screen: null, leg: 0 });
    expect(show.landings).toEqual([]);
    await expect(page.getByTestId("callout-text")).toBeHidden();
  });

  test("never covers the HUD, in any window", async ({ page }) => {
    test.setTimeout(120_000);
    // Where the hand is comes from its pose, not from the pixels.
    await drawNothing(page);
    await page.goto(scenarioUrl("run-start", "hand"));
    await waitForReady(page);
    const sizes = [
      [1280, 720],
      [1024, 768],
      [800, 600],
      [600, 900],
      [1280, 1024],
      [900, 900],
      [768, 1024],
    ] as const;
    for (const [i, [width, height]] of sizes.entries()) {
      if (i > 0 && i % 3 === 0) {
        // Three windows take a visit's darts. Wait for the opponent's visit to pass.
        const waiting = async (): Promise<boolean> => {
          const { game } = await readPlay(page);
          return game.turn !== 0 || game.phase !== "aiming";
        };
        for (let t = 0; t < 12_000 && (await waiting()); t += 200) await advance(page, 200);
        expect(await waiting()).toBe(false);
      }
      await resizeTo(page, { width, height });
      const check = async (moment: string): Promise<void> => {
        // The hand is posed as the frame is drawn.
        await drawFrame(page);
        const { points, covered } = await coveredHud(page, HUD_PARTS);
        expect(points, `the hand shows ${moment} at ${width}x${height}`).toBeGreaterThan(100);
        expect(covered, `what the hand covers ${moment} at ${width}x${height}`).toEqual([]);
      };
      await advance(page, 900);
      await check("drawn back");
      // Low and to the left: the hand follows the aim that way, towards the line of help.
      await throwAt(page, { x: -120, y: -160 });
      await check("letting go");
      await advance(page, 5 * STEP_MS);
      await check("following through");
      await advance(page, 5 * STEP_MS);
      if (i % 3 !== 2) await check("dropping away");
      await advance(page, 400);
    }
  });

  // The last are what the habit says of itself, for which there is room in the widest windows.
  for (const [scenario, note, ...says] of [
    // Two hazards that are new, under a habit.
    ["habit-shuts-up-shop", ".hud-hazard-about", ".hud-quirk-about", ".hud-quirk-detail"],
    // The same under a rule twist.
    ["twist-stay-on", ".hud-hazard-about"],
    // The hint of a first hazard, which stands where what the player earns does.
    ["leg-first-hazard", ".hud-tip", ".hud-quirk-detail"],
    // Three things earned at once, also under the fullest column: a rule twist, a habit and two hazards.
    ["leg-earned", ".hud-earned-note"],
    ["leg-earned-twist", ".hud-earned-note"],
  ] as const) {
    test(`never covers the notes of ${scenario}, in any window or size of the writing`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await drawNothing(page);
      const sizes = [
        [800, 600],
        [1024, 768],
        [1080, 720],
        [1280, 1024],
        [1000, 900],
        [900, 900],
        [768, 1024],
        [600, 900],
        [600, 1000],
        [1280, 800],
        [1280, 720],
        [1300, 720],
        [1400, 720],
        [1460, 720],
        [2560, 1080],
        [3440, 1440],
      ] as const;
      await page.goto(scenarioUrl(scenario, "1"));
      await waitForReady(page);
      // Time stands still from one window to the next, so the hand is in the same pose in all of them.
      const check = async (moment: string): Promise<void> => {
        for (const [width, height] of sizes) {
          const where = `${moment} at ${width}x${height}`;
          await resizeTo(page, { width, height });
          await drawFrame(page);
          await expect(page.locator(note).filter({ visible: true }), where).not.toHaveCount(0);
          expect.soft(await coveredNotes(page), where).toEqual([]);
          if (width / height <= 2) continue;
          for (const line of says) {
            await expect.soft(page.locator(line), `${line} ${where}`).toBeVisible();
          }
        }
      };
      const drawn = async (): Promise<boolean> => (await readPlay(page)).show.hand === "ready";
      for (let t = 0; t < 6000 && !(await drawn()); t += 200) await advance(page, 200);
      await advance(page, 600);
      await check("drawn back");
      // To the right, where the hand follows the aim towards them.
      await throwAt(page, { x: 120, y: -40 });
      await check("letting go");
      await advance(page, 5 * STEP_MS);
      await check("following through");
    });
  }

  // Under a rule twist and a habit. At the top is where the hand reaches highest as it lets go.
  for (const [where, aim] of [
    ["at the top", { x: 100, y: 130 }],
    ["on the treble 20", { x: 0, y: 103 }],
    ["on the right", { x: 120, y: -40 }],
  ] as const) {
    test(`never covers the longest notes two hazards can have, with the aim ${where}`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await drawNothing(page);
      await page.goto(scenarioUrl("habit-shuts-up-shop", "1"));
      await waitForReady(page);
      const status = page.getByTestId("quirk-status");
      const says = (now: boolean): Promise<void> =>
        status.evaluate((e, now) => e.toggleAttribute("hidden", !now), now).then(() => {});
      const check = async (moment: string): Promise<void> => {
        for (const [width, height] of [
          [1024, 768],
          [1080, 720],
          [1280, 800],
          [1920, 1200],
          [1280, 720],
          [1920, 1080],
          [1400, 720],
          [1440, 720],
          [1460, 720],
          [2560, 1080],
        ] as const) {
          const at = `${moment} at ${width}x${height}`;
          await resizeTo(page, { width, height });
          await drawFrame(page);
          await expect(page.locator(".hud-hazard-about"), at).toHaveCount(2);
          await expect(page.locator(".hud-twist"), at).toBeVisible();
          await says(true);
          await expect(status, at).toBeVisible();
          expect.soft(await coveredNotes(page, HAZARD_CONTENT), at).toEqual([]);
          // A habit that is doing nothing right now says what to do about it, where there is room.
          await says(false);
          expect.soft(await coveredNotes(page, HAZARD_CONTENT), `${at}, no status`).toEqual([]);
        }
      };
      const drawn = async (): Promise<boolean> => (await readPlay(page)).show.hand === "ready";
      for (let t = 0; t < 6000 && !(await drawn()); t += 200) await advance(page, 200);
      await advance(page, 600);
      await check("drawn back");
      await throwAt(page, aim);
      await check("letting go");
      await advance(page, 5 * STEP_MS);
      await check("following through");
    });
  }

  test("stays put with reduced motion, and only opens and closes", async ({ page }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(scenarioUrl("hand-rest", "1"));
    await waitForReady(page);
    const corner = async (): Promise<string> => {
      await drawFrame(page);
      // The lowest row of points: where the sleeve leaves the view.
      const points = await page.evaluate(() => window.__oche?.handFootprint() ?? []);
      const xs = points.filter((p) => p.y > 0.97).map((p) => p.x);
      return `${Math.min(...xs).toFixed(2)} ${Math.max(...xs).toFixed(2)}`;
    };
    await advance(page, 100);
    const rest = await corner();
    await advance(page, 700);
    expect((await readPlay(page)).show.dartInHand).toBe(true);
    expect(await corner()).toBe(rest);
    // The script throws at 900 ms.
    await advance(page, 200);
    expect((await readPlay(page)).show).toMatchObject({ hand: "throw", dartInHand: false });
    expect(await corner()).toBe(rest);
  });
});
