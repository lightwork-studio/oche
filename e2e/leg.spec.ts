import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import { count } from "../src/ui/count";
import { characterOn } from "./content";
import { advance, expect, readState, scenarioUrl, sendInput, test, waitForReady } from "./support";

type State = Awaited<ReturnType<typeof readState>>;
type Game = NonNullable<State["game"]>;

async function read(page: Page): Promise<{ game: Game; hud: NonNullable<State["hud"]> }> {
  const { game, hud } = await readState(page);
  if (game === null || hud === null) throw new Error("the page shows no game");
  return { game, hud };
}

/**
 * One dart through the hook, as a player throws it: point at `at`, hold the breath until it
 * settles, click, let go of the breath, and wait for the dart to stick.
 */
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

/** The HUD on screen matches the model it is drawn from. */
async function expectHudOnScreen(page: Page): Promise<void> {
  const { hud } = await read(page);
  for (const [i, p] of hud.players.entries()) {
    await expect(page.getByTestId(`score-${i}`)).toHaveText(count(p.score));
    await expect(page.getByTestId(`player-${i}`)).toHaveAttribute("data-active", String(p.active));
  }
  await expect(page.getByTestId("visit-total")).toHaveText(count(hud.visit.total));
  await expect(page.getByTestId("darts-left")).toHaveAttribute(
    "data-left",
    String(hud.visit.dartsLeft),
  );
  const timer = page.getByTestId("visit-timer");
  if (hud.timer === null) await expect(timer).toBeHidden();
  else await expect(page.getByTestId("timer-seconds")).toHaveText(`${hud.timer.seconds}s`);
  const hint = page.getByTestId("checkout-hint");
  if (hud.checkout === null) await expect(hint).toBeHidden();
  else await expect(hint).toHaveText(`OUT${hud.checkout.join("")}`);
  // The economy: gold, run score, the hot streak and the crowd.
  const economy = hud.economy;
  if (economy === null) throw new Error("the player's leg shows no economy");
  await expect(page.getByTestId("economy")).toBeVisible();
  await expect(page.getByTestId("gold")).toHaveText(count(economy.gold));
  await expect(page.getByTestId("run-score")).toHaveText(count(economy.score));
  await expect(page.getByTestId("streak")).toHaveAttribute(
    "data-level",
    String(economy.streak.level),
  );
  await expect(page.getByTestId("streak-multiplier")).toHaveText(economy.streak.multiplier);
  await expect(page.getByTestId("crowd")).toHaveAttribute(
    "data-fraction",
    economy.crowd.fraction.toFixed(2),
  );
  await expect(page.getByTestId("crowd-multiplier")).toHaveText(economy.crowd.multiplier);
}

test.describe("a leg against the AI", () => {
  test("plays the run's first leg to a result through the hook, and the next leg starts", async ({
    page,
  }) => {
    // A whole leg through the hook, which can take a while on CI's software WebGL.
    test.setTimeout(120_000);
    const foe = characterOn("leg-e2e-2");
    await page.goto(scenarioUrl("run-start", "leg-e2e-2"));
    await waitForReady(page);
    const start = await read(page);
    expect(start.game).toMatchObject({
      phase: "aiming",
      seats: [
        { kind: "human", name: "You" },
        { kind: "ai", id: foe.id, name: foe.name },
      ],
      scores: [501, 501],
      turn: 0,
      result: null,
    });
    expect(start.hud.timer).toEqual({ seconds: 15, fraction: 1, urgent: false });
    await expect(page.getByTestId("turn-name")).toHaveText("Your throw");
    await expectHudOnScreen(page);

    let sawHint = false;
    let sawOpponent = false;
    let darts = 0;
    for (let step = 0; step < 600; step++) {
      const { game, hud } = await read(page);
      if (game.phase === "leg-over") break;
      if (game.phase === "aiming" && game.turn === 0) {
        // Aim down the checkout route when there is one, otherwise at the treble 20.
        if (!sawHint && hud.checkout !== null) {
          sawHint = true;
          expect(hud.checkout).toEqual(game.checkout?.map((d) => d.label));
          await expectHudOnScreen(page);
        }
        await throwDart(page, game.checkout?.[0]?.aim ?? TREBLE_20);
        darts++;
      } else {
        if (!sawOpponent && game.turn === 1 && game.phase === "flight") {
          // The AI's dart flies like the player's, with the player's reticle hidden.
          sawOpponent = true;
          expect(game.darts.at(-1)?.stuck).toBe(false);
          await expect(page.getByTestId("turn-name")).toHaveText(`${foe.name}'s throw`);
          await expect(page.getByTestId("reticle")).toBeHidden();
          await expectHudOnScreen(page);
        }
        await advance(page, game.turn === 1 && game.phase === "aiming" ? 700 : 500);
      }
    }

    const { game, hud } = await read(page);
    expect(game.phase).toBe("leg-over");
    expect(sawHint && sawOpponent).toBe(true);
    const result = game.result;
    if (result === null) throw new Error("the leg is over with no result");
    expect(game.scores[result.winner]).toBe(0);
    expect(game.legsWon).toEqual(result.winner === 0 ? [1, 0] : [0, 1]);
    expect(result.stats[0]?.darts).toBe(darts);
    expect(result.stats[result.winner]?.scored).toBe(501);

    // The result card shows who won, with each player's darts and average.
    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.getByTestId("result-title")).toHaveText(
      result.winner === 0 ? "Leg won" : "Leg lost",
    );
    expect(hud.result?.rows.map((r) => r.darts)).toEqual(result.stats.map((s) => s.darts));
    await expect(page.getByTestId("result-stats")).toContainText(
      `You${darts}${result.stats[0]?.average.toFixed(2)}`,
    );
    // Against an opponent there is only the one leg, so nothing counts them.
    await expect(page.getByTestId("result-legs")).toBeHidden();
    await expect(page.getByTestId("scoreboard")).not.toContainText("Legs");
    await expect(page.getByTestId("player-0")).toContainText("Starts");
    await expect(page.getByTestId("player-1")).not.toContainText("Starts");

    // The result stands until the rematch: time passes and clicks on the board throw nothing.
    const atBoard = { x: 0.5, y: 0.2 };
    await sendInput(page, { type: "pointer-move", ...atBoard });
    await sendInput(page, { type: "pointer-down", ...atBoard, button: 0 });
    await sendInput(page, { type: "pointer-up", ...atBoard, button: 0 });
    await advance(page, 5000);
    expect((await read(page)).game).toMatchObject({
      phase: "leg-over",
      scores: game.scores,
      darts: game.darts,
    });

    // The player won the run's first leg, so the card moves the run on to the next.
    expect(result.winner).toBe(0);
    await expect(page.getByTestId("result-action")).toHaveText("Next leg");
    expect((await readState(page)).run).toMatchObject({
      leg: 0,
      status: "playing",
      stats: { legsPlayed: 1, legsWon: 1 },
    });
    // "Next leg" opens the shop first, and its Continue starts the next leg.
    await page.getByTestId("result-action").click();
    // Past the shop's guard, which ignores its buttons for a moment once it is on show.
    await advance(page, 400);
    await expect(page.getByTestId("shop")).toBeVisible();
    expect((await readState(page)).run).toMatchObject({ leg: 0, screen: "shop" });
    await page.getByTestId("shop-continue").click();
    await advance(page, 20);
    const next = await read(page);
    const nextFoe = characterOn("leg-e2e-2", 1);
    expect(next.game).toMatchObject({
      phase: "aiming",
      seats: [
        { kind: "human", name: "You" },
        { kind: "ai", id: nextFoe.id, name: nextFoe.name },
      ],
      scores: [501, 501],
      // The opponent starts the second leg.
      turn: 1,
      player: 1,
      darts: [],
      result: null,
    });
    expect((await readState(page)).run).toMatchObject({ leg: 1, venue: "back-room" });
    // The gold and run score the first leg earned carry over; the crowd and streak start again.
    expect(game.economy?.gold).toBeGreaterThan(0);
    expect(next.game.economy).toMatchObject({
      gold: game.economy?.gold,
      score: game.economy?.score,
      crowd: { level: 30 },
      streak: { level: 0 },
    });
    await expect(page.getByTestId("result")).toBeHidden();
    await expect(page.getByTestId("turn-name")).toHaveText(`${nextFoe.name}'s throw`);
    await expect(page.getByTestId("run-leg")).toHaveText("Leg 2 of 13");
    await expectHudOnScreen(page);
  });

  test("runs out the visit timer, counting the darts left as misses", async ({ page }) => {
    await page.goto(scenarioUrl("run-start", "timer-e2e"));
    await waitForReady(page);
    await advance(page, 10_200);
    await expect(page.getByTestId("timer-seconds")).toHaveText("5s");
    await expect(page.getByTestId("visit-timer")).toHaveAttribute("data-urgent", "true");

    await advance(page, 5000);
    const { game, hud } = await read(page);
    expect(game).toMatchObject({ phase: "visit-over", scores: [501, 501], player: 1 });
    expect(game.darts.map((d) => d.timedOut)).toEqual([true, true, true]);
    expect(hud.visit).toMatchObject({ slots: ["MISS", "MISS", "MISS"], status: "time" });
    await expect(page.getByTestId("visit-status")).toHaveText("Out of time");
    await expect(page.getByTestId("visit-slots")).toHaveText("MISSMISSMISS");
    // Three misses empty the crowd.
    expect(hud.economy).toMatchObject({ gold: 0, crowd: { fraction: 0, multiplier: "×1.00" } });
    await expect(page.getByTestId("crowd-multiplier")).toHaveText("×1.00");

    // Then it is the AI's visit, which has no timer.
    await advance(page, 1500);
    expect((await read(page)).game).toMatchObject({ turn: 1, timer: null });
    await expect(page.getByTestId("visit-timer")).toBeHidden();
  });

  test("a second click right after Rematch throws no dart, and the button's press isn't a throw", async ({
    page,
  }) => {
    // The AI started this leg and wins it, so the player starts the rematch.
    await page.goto(scenarioUrl("leg-lost", "16"));
    await waitForReady(page);
    await advance(page, 3600);
    expect((await read(page)).game).toMatchObject({ phase: "leg-over", result: { winner: 1 } });

    // The HUD shows a new state by the next display frame, so wait for the card to be drawn.
    await expect(page.getByTestId("result-action")).toHaveText("Rematch");
    await advance(page, 400);
    const box = await page.getByTestId("result-action").boundingBox();
    if (!box) throw new Error("no rematch button on screen");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    // The press stops at the button: the game doesn't see a button held.
    expect((await readState(page)).input.buttons).toEqual([]);
    await page.mouse.up();
    await advance(page, 17);
    expect((await read(page)).game).toMatchObject({ phase: "aiming", turn: 0, darts: [] });
    await expect(page.getByTestId("result")).toBeHidden();

    // The second click of a double click lands on the board once the card is gone.
    await page.mouse.click(x, y);
    await advance(page, 50);
    expect((await read(page)).game).toMatchObject({ phase: "aiming", darts: [] });

    // Once the guard's half second is over, a click throws again.
    await advance(page, 500);
    await page.mouse.click(x, y);
    await advance(page, 20);
    expect((await read(page)).game.darts).toHaveLength(1);
  });
});
