import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import {
  advance,
  drawFrame,
  expect,
  readState,
  resizeTo,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

type Game = NonNullable<Awaited<ReturnType<typeof readState>>["game"]>;

async function readGame(page: Page): Promise<Game> {
  const { game } = await readState(page);
  if (game === null) throw new Error("the page shows no game");
  return game;
}

async function toViewport(page: Page, point: Vec2): Promise<{ x: number; y: number }> {
  return page.evaluate((p) => {
    if (!window.__oche) throw new Error("no test hook on this page");
    return window.__oche.boardToViewport(p);
  }, point);
}

/** Clicks the primary button at a board point, as a player would. */
async function clickAt(page: Page, point: Vec2): Promise<void> {
  const at = await toViewport(page, point);
  await sendInput(page, { type: "pointer-move", ...at });
  await sendInput(page, { type: "pointer-down", ...at, button: 0 });
  await sendInput(page, { type: "pointer-up", ...at, button: 0 });
}

const TREBLE_20: Vec2 = { x: 0, y: 103 };

test.describe("throwing at the board", () => {
  test("throws a visit of 3 darts through the hook and sees the score update", async ({ page }) => {
    await page.goto(scenarioUrl("run-start", "throw-e2e"));
    await waitForReady(page);
    const readout = page.getByTestId("score-0");
    expect(await readGame(page)).toMatchObject({
      phase: "aiming",
      scores: [501, 501],
      dartsLeft: 3,
      darts: [],
    });
    await expect(readout).toHaveText("501");

    let thrown = 0;
    for (let i = 0; i < 3; i++) {
      // Aim, let the reticle sway a little, then click.
      const at = await toViewport(page, TREBLE_20);
      await sendInput(page, { type: "pointer-move", ...at });
      await advance(page, 400);
      await clickAt(page, TREBLE_20);
      await advance(page, 50);

      const inFlight = await readGame(page);
      expect(inFlight.phase).toBe("flight");
      expect(inFlight.darts).toHaveLength(i + 1);
      expect(inFlight.darts[i]?.stuck).toBe(false);
      // The match counts a dart only once it sticks.
      expect(inFlight.scores).toEqual([501 - thrown, 501]);

      await advance(page, 300);
      const landed = await readGame(page);
      const dart = landed.darts[i];
      if (!dart) throw new Error(`dart ${i + 1} is missing`);
      expect(dart.stuck).toBe(true);
      expect(dart.outcome).toBe("scored");
      // It lands near the aim: within the sway's reach plus the scatter.
      expect(Math.hypot(dart.x - TREBLE_20.x, dart.y - TREBLE_20.y)).toBeLessThan(50);
      expect(dart.score).toBeGreaterThan(0);
      thrown += dart.score;
      expect(landed.scores).toEqual([501 - thrown, 501]);
      await expect(readout).toHaveText(String(501 - thrown));
      await expect(page.getByTestId("visit-total")).toHaveText(String(thrown));
    }

    // The visit is over: the darts stay in the board for a moment, then are pulled out, and it
    // is the opponent's visit.
    const over = await readGame(page);
    expect(over.phase).toBe("visit-over");
    expect(over.darts).toHaveLength(3);
    await expect(page.getByTestId("visit-total")).toHaveText(String(thrown));
    await advance(page, 1500);
    expect(await readGame(page)).toMatchObject({
      phase: "aiming",
      scores: [501 - thrown, 501],
      turn: 1,
      dartsLeft: 3,
      darts: [],
    });
    await expect(readout).toHaveText(String(501 - thrown));
  });

  test("aims where the mouse points on the board", async ({ page }) => {
    await page.goto(scenarioUrl("run-start", "aim"));
    await waitForReady(page);
    for (const point of [TREBLE_20, { x: -120, y: -60 }, { x: 166, y: 0 }]) {
      const at = await toViewport(page, point);
      await sendInput(page, { type: "pointer-move", ...at });
      await advance(page, 20);
      const { aim } = await readGame(page);
      expect(Math.abs(aim.x - point.x)).toBeLessThan(0.5);
      expect(Math.abs(aim.y - point.y)).toBeLessThan(0.5);
    }
    // Nothing changes what a field scores here, so no number says so.
    await expect(page.getByTestId("aim-points")).toBeHidden();
    // The real mouse aims the same way.
    const at = await toViewport(page, { x: 40, y: -90 });
    await page.mouse.move(at.x * 1280, at.y * 720);
    await advance(page, 20);
    const { aim } = await readGame(page);
    expect(Math.hypot(aim.x - 40, aim.y + 90)).toBeLessThan(2);
  });

  test("shows what the aimed field scores with upgrades that change it, while a dart can be thrown", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto(scenarioUrl("leg-changed-scores", "1"));
    await waitForReady(page);
    const number = page.getByTestId("aim-points");
    // A new frame can take a while on CI's software GPU.
    const soon = { timeout: 30_000 };
    const aimAt = async (point: Vec2): Promise<void> => {
      await sendInput(page, { type: "pointer-move", ...(await toViewport(page, point)) });
      await advance(page, 20);
    };
    await expect(number).toHaveText("70", soon); // the bull, before the mouse moves
    await aimAt(TREBLE_20);
    await expect(number).toHaveText("108", soon);
    await aimAt({ x: 0, y: 150 });
    await expect(number).toHaveText("0", soon);
    await aimAt({ x: 0, y: 166 });
    await expect(number).toHaveText("40", soon);
    await expect(number).toBeVisible();
    await aimAt({ x: 0, y: 200 });
    await expect(number, "off the board").toBeHidden(soon);

    await aimAt(TREBLE_20);
    await expect(number).toBeVisible(soon);
    // It stays beside the aim in a window of another size.
    for (const size of [
      { width: 960, height: 540 },
      { width: 1600, height: 900 },
      { width: 1280, height: 720 },
    ]) {
      await resizeTo(page, size);
      await drawFrame(page);
      const aim = await toViewport(page, (await readGame(page)).aim);
      const box = await number.boundingBox();
      if (box === null) throw new Error("the number isn't on screen");
      const u = Math.max(size.height / 720, 12 / 13);
      const right = box.x - aim.x * size.width;
      const up = aim.y * size.height - (box.y + box.height);
      const at = `beside the aim at ${size.width} × ${size.height}`;
      expect(right, at).toBeGreaterThan(20 * u);
      expect(right, at).toBeLessThan(40 * u);
      expect(up, at).toBeGreaterThan(0);
      expect(up, at).toBeLessThan(20 * u);
    }

    // The smoke comes over the aim, and hides the number with the field.
    const strength = () => number.evaluate((text) => Number(text.closest("svg")?.style.opacity));
    await expect.poll(strength, soon).toBeGreaterThan(0.95);
    await advance(page, 4300);
    await expect.poll(strength, soon).toBeLessThan(0.5);

    await clickAt(page, TREBLE_20);
    await advance(page, 50);
    expect((await readGame(page)).phase).toBe("flight");
    await expect(number, "a dart in the air").toBeHidden(soon);
  });

  test("steadies the reticle while the breathe key is held, for a limited time", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-start", "breathe"));
    await waitForReady(page);
    const at = await toViewport(page, TREBLE_20);
    await sendInput(page, { type: "pointer-move", ...at });
    await advance(page, 100);
    const full = (await readGame(page)).breath.leftMs;
    expect(full).toBeGreaterThan(0);

    await sendInput(page, { type: "key-down", code: "Space", key: " " });
    await advance(page, 500);
    const held = await readGame(page);
    expect(held.breath.steadiness).toBe(1);
    expect(held.breath.leftMs).toBeLessThan(full);
    // A settled breath keeps the reticle close to the aim.
    expect(Math.hypot(held.reticle.x - held.aim.x, held.reticle.y - held.aim.y)).toBeLessThan(12);

    await advance(page, full);
    const spent = await readGame(page);
    expect(spent.breath.leftMs).toBe(0);
    expect(spent.breath.steadiness).toBe(0);
    await sendInput(page, { type: "key-up", code: "Space", key: " " });
  });

  test("lets a real click through the reticle and HUD layers to the game's canvas", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-start", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("scoreboard")).toBeVisible();
    // Record what the browser hit-tests each press to. A layer that caught the mouse would be the
    // target instead of the WebGL canvas.
    await page.evaluate(() => {
      const targets: string[] = [];
      (window as unknown as { pressTargets: string[] }).pressTargets = targets;
      window.addEventListener(
        "pointerdown",
        (e) => {
          const t = e.target as Element;
          targets.push(
            `${t.tagName.toLowerCase()}${t.hasAttribute("data-engine") ? "[webgl]" : ""}`,
          );
        },
        { capture: true },
      );
    });
    // Over the reticle, which sits on the aim point, and over each of the HUD's panels.
    const reticle = (await readGame(page)).reticle;
    const atReticle = await toViewport(page, reticle);
    await page.mouse.click(atReticle.x * 1280, atReticle.y * 720);
    const panels = ["scoreboard", "visit", "turn", "run-bar", "controls-hint"];
    for (const panel of panels) {
      const box = await page.getByTestId(panel).boundingBox();
      if (!box) throw new Error(`no ${panel} on screen`);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    }
    expect(
      await page.evaluate(() => (window as unknown as { pressTargets: string[] }).pressTargets),
    ).toEqual(Array(1 + panels.length).fill("canvas[webgl]"));
    await advance(page, 20);
    expect((await readGame(page)).darts).toHaveLength(1);
  });
});
