import { DEFAULT_SEED } from "../src/scenarios/registry";
import { advance, expect, readState, scenarioUrl, sendInput, test, waitForReady } from "./support";

test.describe("test hook in the test build", () => {
  test("starts the scenario and seed from the URL with time frozen", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "abc-42"));
    await waitForReady(page);

    expect(await readState(page)).toEqual({
      scenario: "board-default",
      seed: "abc-42",
      clock: { mode: "manual", frame: 0, timeMs: 0 },
      input: { pointer: null, buttons: [], keys: [] },
      controls: null,
      venue: "back-room",
      game: null,
      hud: null,
      run: null,
      juice: null,
      moments: null,
      banter: null,
      show: null,
      sounds: [],
      audio: { status: "waiting", scene: null, ready: 0, music: null, crowd: null },
      settings: {
        volume: 70,
        effects: 100,
        music: 70,
        crowd: 80,
        muted: false,
        reducedMotion: false,
        throwing: "click",
        swayAssist: "off",
        seen: [],
        runSummary: null,
        dailySummary: null,
        textSize: "normal",
        colours: "usual",
        bindings: {},
      },
    });

    // Real time passing doesn't move a frozen clock.
    await page.waitForTimeout(300);
    expect((await readState(page)).clock.frame).toBe(0);

    await advance(page, 1000);
    const { clock } = await readState(page);
    expect(clock.frame).toBe(60);
    expect(clock.timeMs).toBeCloseTo(1000, 6);
  });

  test("is ready only once the graphics card has drawn the first frames", async ({ page }) => {
    // A card that says it isn't done until the test lets it.
    await page.addInitScript(() => {
      const card = { asked: 0, done: false };
      Object.assign(window, { card });
      const { prototype } = WebGL2RenderingContext;
      const { getSyncParameter } = prototype;
      prototype.getSyncParameter = function (this: WebGL2RenderingContext, mark, name) {
        card.asked++;
        return card.done ? getSyncParameter.call(this, mark, name) : this.UNSIGNALED;
      };
    });
    await page.goto(scenarioUrl("board-default", "1"));
    type CardWindow = Window & { card: { asked: number; done: boolean } };
    await page.waitForFunction(() => (window as unknown as CardWindow).card.asked > 20);
    expect(await page.evaluate(() => window.__oche?.isReady())).toBe(false);
    await page.evaluate(() => {
      (window as unknown as CardWindow).card.done = true;
    });
    await waitForReady(page);
  });

  test("injects pointer and key input that the game reads back", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);

    await sendInput(page, { type: "pointer-move", x: 0.25, y: 0.75 });
    await sendInput(page, { type: "pointer-down", x: 0.5, y: 0.5, button: 0 });
    await sendInput(page, { type: "key-down", code: "Space", key: " " });
    expect((await readState(page)).input).toEqual({
      pointer: { x: 0.5, y: 0.5 },
      buttons: [0],
      keys: ["Space"],
    });

    await sendInput(page, { type: "pointer-up", x: 0.5, y: 0.5, button: 0 });
    await sendInput(page, { type: "key-up", code: "Space", key: " " });
    expect((await readState(page)).input).toEqual({
      pointer: { x: 0.5, y: 0.5 },
      buttons: [],
      keys: [],
    });
  });

  test("keeps the buttons mask of injected pointer events like a real mouse", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seenButtons: string[] }).seenButtons = seen;
      for (const type of ["pointerdown", "pointermove", "pointerup"]) {
        window.addEventListener(type, (e) => {
          const p = e as PointerEvent;
          seen.push(`${p.type} button=${p.button} buttons=${p.buttons}`);
        });
      }
    });

    await sendInput(page, { type: "pointer-down", x: 0.5, y: 0.5, button: 0 });
    await sendInput(page, { type: "pointer-move", x: 0.6, y: 0.5 });
    await sendInput(page, { type: "pointer-down", x: 0.6, y: 0.5, button: 2 });
    await sendInput(page, { type: "pointer-up", x: 0.6, y: 0.5, button: 0 });
    await sendInput(page, { type: "pointer-move", x: 0.7, y: 0.5 });
    expect((await readState(page)).input.buttons).toEqual([2]);
    await sendInput(page, { type: "pointer-up", x: 0.7, y: 0.5, button: 2 });

    expect(
      await page.evaluate(() => (window as unknown as { seenButtons: string[] }).seenButtons),
    ).toEqual([
      "pointerdown button=0 buttons=1",
      "pointermove button=-1 buttons=1",
      // Only the first button goes down and only the last one up. The others do so in moves.
      "pointermove button=2 buttons=3",
      "pointermove button=0 buttons=2",
      "pointermove button=-1 buttons=2",
      "pointerup button=2 buttons=0",
    ]);
    expect((await readState(page)).input.buttons).toEqual([]);
  });

  test("reads real mouse and keyboard input the same way it injects it", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);

    // The viewport is 1280 by 720 and the game fills it.
    await page.mouse.move(320, 540);
    await page.mouse.down();
    await page.keyboard.down("KeyB");
    expect((await readState(page)).input).toEqual({
      pointer: { x: 0.25, y: 0.75 },
      buttons: [0],
      keys: ["KeyB"],
    });
    await page.mouse.up();
    await page.keyboard.up("KeyB");
    expect((await readState(page)).input).toMatchObject({ buttons: [], keys: [] });
  });

  test("starts the game on its title with the default seed when the URL names no scenario", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForReady(page);
    expect(await readState(page)).toMatchObject({
      scenario: null,
      seed: DEFAULT_SEED,
      run: { screen: "title" },
    });
    await expect(page.locator("#app canvas")).toBeVisible();
    await expect(page.getByTestId("title")).toBeVisible();
  });

  test("reports an unknown scenario instead of showing something else", async ({
    page,
    pageErrors,
  }) => {
    await page.goto(scenarioUrl("no-such-scenario", "1"));
    await page.waitForFunction(() => window.__oche?.error() != null);

    const error = await page.evaluate(() => window.__oche?.error());
    expect(error).toContain('unknown scenario "no-such-scenario"');
    expect(error).toContain("board-default");
    await expect(page.getByTestId("boot-error")).toContainText("no-such-scenario");
    await expect(page.locator("#app canvas")).toHaveCount(0);
    expect(await page.evaluate(() => window.__oche?.isReady())).toBe(false);
    await expect(readState(page)).rejects.toThrow(/failed to start/);

    // The page reports the failure on the console too. That is the expected error here.
    expect(pageErrors).toEqual([expect.stringContaining("no-such-scenario")]);
    pageErrors.length = 0;
  });
});
