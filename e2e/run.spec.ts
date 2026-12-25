import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import { foeOn } from "./content";
import { advance, expect, pickStyle, readState, test, waitForReady } from "./support";

type Game = NonNullable<Awaited<ReturnType<typeof readState>>["game"]>;

async function game(page: Page): Promise<Game> {
  const { game } = await readState(page);
  if (game === null) throw new Error("the page shows no game");
  return game;
}

/** One dart as a player throws it: aim, hold the breath, click, and wait for it to stick. */
async function throwDart(page: Page, at: Vec2): Promise<void> {
  await page.evaluate((point) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const p = hook.boardToViewport(point);
    hook.input({ type: "pointer-move", ...p });
    hook.input({ type: "key-down", code: "Space", key: " " });
    hook.advance(300);
    hook.input({ type: "pointer-down", ...p, button: 0 });
    hook.input({ type: "pointer-up", ...p, button: 0 });
    hook.input({ type: "key-up", code: "Space", key: " " });
    hook.advance(300);
  }, at);
}

const TREBLE_20: Vec2 = { x: 0, y: 103 };

/**
 * The parts of the leg a reload must keep: the scores, the visit, the darts in the board, the
 * aiming time used, and the gold, run score, crowd and hot streak.
 */
function legOf(g: Game) {
  return {
    timer: g.timer,
    phase: g.phase,
    player: g.player,
    turn: g.turn,
    scores: g.scores,
    dartsLeft: g.dartsLeft,
    visitTotal: g.visitTotal,
    darts: g.darts,
    economy: g.economy,
  };
}

test.describe("a run", () => {
  test("picks up mid-leg after a reload, at the same scores and darts", async ({ page }) => {
    // Two page loads, each of which can take 10 s on CI's software WebGL.
    test.setTimeout(60_000);
    await page.goto("/?seed=run-e2e");
    await waitForReady(page);
    // The title, with nothing saved to continue. New run and a style play the page's seed, and clicks
    // are held off for a moment after them.
    expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: false });
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 600);
    expect((await readState(page)).run).toMatchObject({
      seed: "run-e2e",
      leg: 0,
      status: "playing",
      screen: null,
      opponent: foeOn("run-e2e"),
      loaded: { status: "empty" },
      saved: { ok: true },
    });
    await expect(page.getByTestId("run-leg")).toHaveText("Leg 1 of 13");
    await expect(page.getByTestId("run-venue")).toHaveText("The Back Room");

    // The player's first visit, the opponent's, and the first dart of the player's next.
    for (let i = 0; i < 3; i++) await throwDart(page, TREBLE_20);
    for (
      let i = 0;
      i < 40 && !((await game(page)).turn === 0 && (await game(page)).phase === "aiming");
      i++
    ) {
      await advance(page, 500);
    }
    await throwDart(page, TREBLE_20);
    // Time spent aiming isn't given back by a reload: it is saved every second while the player
    // aims, and the rest when the page goes.
    await advance(page, 1500);
    const before = await game(page);
    expect(before).toMatchObject({ phase: "aiming", turn: 0, dartsLeft: 2 });
    expect(before.darts).toHaveLength(1);
    expect(before.timer?.leftMs).toBeLessThan((before.timer?.totalMs ?? 0) - 1500);
    expect(before.scores[0]).toBeLessThan(501);
    expect(before.scores[1]).toBeLessThan(501);
    expect(before.economy?.gold).toBeGreaterThan(0);

    // The latest save, and the one before it kept as the backup.
    const files = await page.evaluate(() => ({
      save: localStorage.getItem("oche.save.run"),
      backup: localStorage.getItem("oche.save.run.backup"),
    }));
    expect(files.save).toContain('"format":"oche-run"');
    expect(files.backup).toContain('"format":"oche-run"');
    expect(files.backup).not.toBe(files.save);

    await page.reload();
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({
      seed: "run-e2e",
      leg: 0,
      screen: "title",
      canContinue: true,
      loaded: { status: "loaded", from: "save", problems: [] },
    });
    await expect(page.getByTestId("title")).toBeVisible();
    await expect(page.getByTestId("title-resume")).toHaveText(
      `Saved run: Leg 1 of 13 at The Back Room, against ${foeOn("run-e2e")}.`,
    );
    // Continue is the way on, so it has the focus.
    await expect(page.getByTestId("continue-run")).toBeFocused();
    expect(legOf(await game(page))).toEqual(legOf(before));

    // Nothing moves while the title waits.
    await advance(page, 2000);
    expect(legOf(await game(page))).toEqual(legOf(before));

    await page.getByTestId("continue-run").click();
    // Clicks are held off for a moment after the button, as after a rematch.
    await advance(page, 600);
    expect((await readState(page)).run?.screen).toBeNull();
    await expect(page.getByTestId("title")).toBeHidden();
    await expect(page.getByTestId("score-0")).toHaveText(String(before.scores[0]));
    await expect(page.getByTestId("score-1")).toHaveText(String(before.scores[1]));
    await expect(page.getByTestId("gold")).toHaveText(String(before.economy?.gold));
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "2");
    await throwDart(page, TREBLE_20);
    const after = await game(page);
    expect(after.darts).toHaveLength(2);
    expect(after.darts[0]).toEqual(before.darts[0]);
    expect(after.dartsLeft).toBe(1);
    expect(after.scores[0]).toBe((before.scores[0] ?? 0) - (after.darts[1]?.score ?? 0));
  });
});
