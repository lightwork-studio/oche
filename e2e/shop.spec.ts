import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import type { HudShop } from "../src/ui/hud-model";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

type State = Awaited<ReturnType<typeof readState>>;

/** One dart through the hook: aim, hold the breath, click, and wait for it to stick. */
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

/** The shop the HUD shows. */
function shopOf(state: State): HudShop {
  const screen = state.hud?.screen;
  if (screen?.kind !== "shop") throw new Error("the shop isn't on show");
  return screen;
}

test.describe("the shop", () => {
  test("opens after a won leg: buy, reroll, continue, and the upgrade plays in the next leg", async ({
    page,
  }) => {
    // A whole leg through the hook, which can take a while on CI's software WebGL.
    test.setTimeout(120_000);
    await page.goto(scenarioUrl("run-start", "shop-e2e"));
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({ leg: 0, opponent: "Regular" });

    // Win the first leg against the ladder's weakest opponent: aim down the checkout route when
    // there is one, otherwise at the treble 20.
    for (let step = 0; step < 600; step++) {
      const { game } = await readState(page);
      if (game === null) throw new Error("the page shows no game");
      if (game.phase === "leg-over") break;
      if (game.phase === "aiming" && game.turn === 0) {
        await throwDart(page, game.checkout?.[0]?.aim ?? TREBLE_20);
      } else {
        await advance(page, 500);
      }
    }
    const won = await readState(page);
    expect(won.game?.result?.winner).toBe(0);
    const gold = won.game?.economy?.gold ?? 0;
    expect(gold).toBeGreaterThan(0);

    // "Next leg" opens the shop, with the gold the leg earned.
    await expect(page.getByTestId("result-action")).toHaveText("Next leg");
    await page.getByTestId("result-action").click();
    // Test builds freeze time: the HUD draws the new screen once time moves. Nothing plays in it.
    // The shop ignores its buttons for a moment once it is on show, so a double click on "Next
    // leg" buys nothing.
    await advance(page, 400);
    await expect(page.getByTestId("shop")).toBeVisible();
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold));
    await expect(page.getByTestId("shop-line")).toHaveText(
      "Before leg 2 of 9 at The Back Room, against Pool Shark.",
    );
    await expect(page.getByTestId("shop")).toContainText("On tap all night");
    await expect(page.getByTestId("shop-slots")).toHaveText("Your dart case · 0 of 4 slots");
    const open = await readState(page);
    expect(open.run).toMatchObject({ leg: 0, screen: "shop", upgrades: [] });
    expect(open.run?.shop?.offers).toHaveLength(3);
    expect(open.run?.shop?.reroll).toEqual({ cost: 5, blocked: null });

    // Buy the cheapest offer on the counter, with the mouse. The press stops at the button.
    const priceOf = (c: HudShop["offers"][number]): number =>
      Number(/^Yours for (\d+)$/.exec(c.action)?.[1]);
    const shop = shopOf(open);
    const buy = shop.offers
      .filter((c) => c.state === "buy")
      .sort((a, b) => priceOf(a) - priceOf(b))[0];
    if (buy === undefined || !("offer" in buy.item))
      throw new Error("the player can afford nothing");
    const id = open.run?.shop?.offers[buy.item.offer ?? 0]?.id;
    const price = priceOf(buy);
    const button = page.getByTestId(`shop-buy-${buy.key}`);
    const box = await button.boundingBox();
    if (!box) throw new Error("no buy button on screen");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    expect((await readState(page)).input.buttons).toEqual([]);
    await page.mouse.up();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - price));
    await expect(page.getByTestId("shop-owned-0")).toContainText(buy.name);
    // The row cuts a long description short, so the whole of it shows on hover.
    await expect(page.getByTestId("shop-owned-0").locator(".hud-owned-about")).toHaveAttribute(
      "title",
      `${buy.name}: ${buy.description}`,
    );
    expect((await readState(page)).run?.upgrades).toEqual([id]);

    // Reroll with the keyboard: the first reroll of the visit costs 5, the next 10.
    await page.keyboard.press("KeyR");
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - price - 5));
    const rerolled = await readState(page);
    expect(rerolled.run?.shop?.reroll.cost).toBe(10);
    await expect(page.getByTestId("shop-reroll")).toContainText("Reroll · 10 gold");
    expect(rerolled.run?.shop?.offers.every((o) => o !== null)).toBe(true);
    expect(rerolled.run?.shop?.offers.map((o) => o?.id)).not.toContain(id);

    // Buy the Bar Towel staple with its number key.
    const towel = shopOf(rerolled).staples.find((c) => c.name === "Bar Towel");
    expect(towel?.state).toBe("buy");
    await page.keyboard.press(`Digit${towel?.key}`);
    await advance(page, 20);
    const spent = price + 5 + 12;
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - spent));
    expect((await readState(page)).run?.upgrades).toEqual([id, "bar-towel"]);

    // Nothing played while the shop was open, and the clicks threw nothing.
    expect(rerolled.game?.phase).toBe("leg-over");
    expect(rerolled.game?.darts).toEqual(won.game?.darts);

    // With the settings open over the shop, the shop's keys do nothing, even with the focus out
    // of the settings (as after a click on the panel's background).
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("KeyR");
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - spent));
    expect((await readState(page)).run?.shop?.reroll.cost).toBe(10);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();

    // Reroll again with the mouse, for 10. The click gives the focus back, so Enter then continues
    // to the next leg rather than rerolling a third time.
    await page.getByTestId("shop-reroll").click();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - spent - 10));
    // The next reroll is affordable, so Enter could still press the button had it kept the focus.
    expect(shopOf(await readState(page)).reroll).toEqual({
      label: "Reroll · 15 gold",
      enabled: true,
    });
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await expect(page.getByTestId("shop")).toBeHidden();
    // The next leg starts with the upgrades active, and the keys and clicks threw no dart.
    const next = await readState(page);
    expect(next.run).toMatchObject({
      leg: 1,
      screen: null,
      shop: null,
      upgrades: [id, "bar-towel"],
      opponent: "Pool Shark",
    });
    const copy = id === "bar-towel" ? "bar-towel#2" : "bar-towel";
    // Beside the leg's hazards, which the HUD lists.
    const hazards = next.hud?.hazards.map((h) => h.id) ?? [];
    expect(hazards.length).toBeGreaterThan(0);
    expect([...(next.run?.effects ?? [])].sort()).toEqual([id, copy, ...hazards].sort());
    expect(next.game).toMatchObject({ phase: "aiming", scores: [501, 501], darts: [] });
    expect(next.game?.economy?.gold).toBe(gold - spent - 10);

    // The run is saved out of the shop, with the upgrades.
    const saved = await page.evaluate(() => localStorage.getItem("oche.save.run"));
    expect(saved).toContain(`"upgrades":["${id}","bar-towel"]`);
    expect(saved).toContain('"shop":null');
  });
});
