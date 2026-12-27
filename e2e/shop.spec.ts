import type { Page } from "@playwright/test";
import { GAME_CONTENT } from "../src/core/content/game";
import { UPGRADE_CONTENT } from "../src/core/content/upgrades";
import { encodeRunSave } from "../src/core/run/save";
import type { Vec2 } from "../src/core/vec2";
import { shopRun } from "../src/scenarios/runs";
import type { HudShop } from "../src/ui/hud-model";
import { characterOn, foeOn, price, refund, reroll } from "./content";
import { focused, look, PAD, plugIn, tap } from "./gamepad";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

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

/**
 * Opens a shop for presses of whatever has the focus, with a gamepad or Enter. `wait` is the time between two of
 * them: the page's clock stands still but for that, since a busy PC would stretch it. `openMs` is how long the
 * shop has been open.
 */
async function openForPresses(
  page: Page,
  way: "gamepad" | "Enter",
  openMs = 400,
  scenario = "run-shop",
) {
  // They draw many frames, which take long on a busy PC.
  test.setTimeout(90_000);
  await plugIn(page);
  await page.goto(scenarioUrl(scenario, "1"));
  await waitForReady(page);
  // The shop ignores its buttons for a moment once it is on show.
  await advance(page, openMs);
  let now = await page.evaluate(() => performance.now());
  const wait = async (ms: number): Promise<void> => {
    now += ms;
    await page.evaluate((at) => {
      performance.now = () => at;
    }, now);
  };
  await wait(0);
  const press = async (): Promise<void> => {
    if (way === "gamepad") return tap(page, PAD.a);
    await page.keyboard.press("Enter");
    await look(page);
  };
  return { press, wait };
}

test.describe("the shop", () => {
  test("writes thousands with a comma, there and at the oche, and has room for them", async ({
    page,
  }) => {
    const run = { ...shopRun(), gold: 12_345, score: 1_234_567 };
    await page.addInitScript(
      (text) => localStorage.setItem("oche.save.run", text),
      encodeRunSave({ run, leg: null }),
    );
    await page.goto("/?seed=rich-e2e");
    await waitForReady(page);
    await page.getByTestId("continue-run").click();
    await advance(page, 400);
    await expect(page.getByTestId("shop-gold")).toHaveText("12,345");
    expect(await textFaults(page)).toEqual([]);
    await page.getByTestId("shop-continue").click();
    await advance(page, 400);
    if ((await readState(page)).run?.screen === "choice") {
      await page.getByTestId("card-safer").click();
      await advance(page, 400);
    }
    await expect(page.getByTestId("gold")).toHaveText("12,345");
    await expect(page.getByTestId("run-score")).toHaveText("1,234,567");
    expect(await textFaults(page)).toEqual([]);
  });

  test("opens after a won leg: buy, reroll, continue, and the upgrade plays in the next leg", async ({
    page,
  }) => {
    // A whole leg through the hook, which can take a while on CI's software WebGL.
    test.setTimeout(120_000);
    await page.goto(scenarioUrl("run-start", "shop-e2e"));
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({ leg: 0, opponent: foeOn("shop-e2e") });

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
    // The card ignores a press in its first moment.
    await advance(page, 400);
    await page.getByTestId("result-action").click();
    // Test builds freeze time: the HUD draws the new screen once time moves. Nothing plays in it.
    // The shop ignores its buttons for a moment once it is on show, so a double click on "Next
    // leg" buys nothing.
    await advance(page, 400);
    await expect(page.getByTestId("shop")).toBeVisible();
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold));
    await expect(page.getByTestId("shop-line")).toHaveText(
      `Before leg 2 of 13 at The Back Room, against ${foeOn("shop-e2e", 1)}.`,
    );
    await expect(page.getByTestId("shop")).toContainText("On tap all night");
    await expect(page.getByTestId("shop-slots")).toHaveText("Your dart case · 0 of 4 slots");
    const open = await readState(page);
    expect(open.run).toMatchObject({ leg: 0, screen: "shop", upgrades: [] });
    expect(open.run?.shop?.offers).toHaveLength(3);
    expect(open.run?.shop?.reroll).toEqual({ cost: reroll(0), blocked: null });

    // Buy the cheapest offer on the counter, with the mouse. The press stops at the button.
    const priceOf = (c: HudShop["offers"][number]): number => c.action.gold ?? Number.NaN;
    const shop = shopOf(open);
    const buy = shop.offers
      .filter((c) => c.state === "buy")
      .sort((a, b) => priceOf(a) - priceOf(b))[0];
    if (buy === undefined || !("offer" in buy.item))
      throw new Error("the player can afford nothing");
    const id = open.run?.shop?.offers[buy.item.offer ?? 0]?.id;
    const paid = priceOf(buy);
    const button = page.getByTestId(`shop-buy-${buy.key}`);
    const box = await button.boundingBox();
    if (!box) throw new Error("no buy button on screen");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    expect((await readState(page)).input.buttons).toEqual([]);
    await page.mouse.up();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - paid));
    await expect(page.getByTestId("shop-owned-0")).toContainText(buy.name);
    // The row may cut a long description short, so the whole of it shows on hover.
    await expect(page.getByTestId("shop-owned-0").locator(".hud-owned-about")).toHaveAttribute(
      "title",
      `${buy.name}: ${buy.description}`,
    );
    expect((await readState(page)).run?.upgrades).toEqual([id]);

    // Reroll with the keyboard: each reroll of a visit costs more than the one before.
    await page.keyboard.press("KeyR");
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - paid - reroll(0)));
    const rerolled = await readState(page);
    expect(rerolled.run?.shop?.reroll.cost).toBe(reroll(1));
    await expect(page.getByTestId("shop-reroll")).toHaveAccessibleName(
      `Reroll the counter for ${reroll(1)} gold`,
    );
    expect(rerolled.run?.shop?.offers.every((o) => o !== null)).toBe(true);
    expect(rerolled.run?.shop?.offers.map((o) => o?.id)).not.toContain(id);

    // Buy the Bar Towel staple with its number key.
    const towel = shopOf(rerolled).staples.find((c) => c.name === "Bar Towel");
    expect(towel?.state).toBe("buy");
    await page.keyboard.press(`Digit${towel?.key}`);
    await advance(page, 20);
    const spent = paid + reroll(0) + price("bar-towel");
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
    expect((await readState(page)).run?.shop?.reroll.cost).toBe(reroll(1));
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();

    // Reroll again with the mouse. The click gives the focus back, so Enter then continues
    // to the next leg rather than rerolling a third time.
    await page.getByTestId("shop-reroll").click();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - spent - reroll(1)));
    // The next reroll is affordable, so Enter could still press the button had it kept the focus.
    expect(shopOf(await readState(page)).reroll).toEqual({
      text: "Reroll",
      gold: 15,
      label: "Reroll the counter for 15 gold",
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
      opponent: foeOn("shop-e2e", 1),
    });
    const copy = id === "bar-towel" ? "bar-towel#2" : "bar-towel";
    // Beside the leg's hazards, which the HUD lists.
    const hazards = next.hud?.hazards.map((h) => h.id) ?? [];
    expect(hazards.length).toBeGreaterThan(0);
    // And beside what their opponent brings.
    const quirk = characterOn("shop-e2e", 1).quirk ?? [];
    expect([...(next.run?.effects ?? [])].sort()).toEqual(
      [id, copy, quirk, ...hazards].flat().sort(),
    );
    expect(next.game).toMatchObject({ phase: "aiming", scores: [501, 501], darts: [] });
    expect(next.game?.economy?.gold).toBe(gold - spent - reroll(1));

    // The run is saved out of the shop, with the upgrades.
    const saved = await page.evaluate(() => localStorage.getItem("oche.save.run"));
    expect(saved).toContain(`"upgrades":["${id}","bar-towel"]`);
    expect(saved).toContain('"shop":null');
  });

  test("a double press on something on tap buys it once, and two presses on purpose buy two", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-shop", "1"));
    await waitForReady(page);
    await advance(page, 400);
    const shop = async () => (await readState(page)).run?.upgrades ?? [];
    const before = await shop();
    const staple = shopOf(await readState(page)).staples.find((s) => s.state === "buy");
    if (typeof staple?.item !== "object") throw new Error("there is nothing on tap to buy");
    const id = staple.item.staple;
    const buy = page.getByTestId(`shop-buy-${staple.key}`);
    await buy.dblclick();
    expect(await shop()).toEqual([...before, id]);
    // Longer than a double press takes.
    await page.waitForTimeout(400);
    await buy.click();
    expect(await shop()).toEqual([...before, id, id]);

    // Pawning asks first, and the second press of a double click is no answer.
    await page.waitForTimeout(400);
    const pawn = page.getByTestId("shop-sell-0");
    await pawn.dblclick();
    await expect(pawn).toContainText("Sure?");
    expect(await shop()).toEqual([...before, id, id]);
    await page.waitForTimeout(600);
    await pawn.click();
    expect(await shop()).toEqual([...before, id, id].slice(1));
  });

  // Every purchase moves something: a card that is sold gets smaller, and the rows of the case move up.
  for (const [width, height, size] of [
    [1280, 720, "normal"],
    [1280, 720, "largest"],
    [800, 600, "large"],
    [600, 900, "largest"],
  ] as const) {
    test(`however often the player clicks at one place, only what they clicked first happens: ${width}×${height}, ${size}`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width, height });
      const held = async () => {
        const { run } = await readState(page);
        return { upgrades: run?.upgrades ?? [], levels: run?.levels ?? {} };
      };
      const enter = async (scenario: string) => {
        const { wait } = await openForPresses(page, "Enter", 400, scenario);
        await page.evaluate((size) => {
          const hud = document.querySelector<HTMLElement>("[data-text-size]");
          if (hud !== null) hud.dataset.textSize = size;
        }, size);
        return wait;
      };
      /** Clicks `times` in a row where the button is now, with a frame after each, and says what is there then. */
      const clicks = async (id: string, times: number): Promise<string> => {
        const button = page.getByTestId(id);
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        if (box === null) throw new Error(`${id} isn't on screen`);
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        await page.mouse.move(x, y);
        for (let clickCount = 1; clickCount <= times; clickCount++) {
          await page.mouse.down({ clickCount });
          await page.mouse.up({ clickCount });
          await advance(page, 20);
        }
        return page.evaluate(
          ([x = 0, y = 0]) =>
            document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? "",
          [x, y],
        );
      };

      // The rows move up as the first is pawned, and another Pawn comes under the pointer.
      let wait = await enter("run-shop-full");
      const full = await held();
      expect(full.upgrades).toHaveLength(4);
      const there = await clicks("shop-sell-0", 6);
      expect(there).toMatch(/^Pawn /);
      expect(await held()).toEqual({ ...full, upgrades: full.upgrades.slice(1) });
      // The same clicks after a stop are an answer to a question of their own.
      await wait(600);
      await clicks("shop-sell-0", 1);
      await expect(page.locator("[data-sure]")).toHaveCount(1);
      expect((await held()).upgrades).toEqual(full.upgrades.slice(1));

      // Each click on Raise is one more level, and at the top nothing else comes in its place.
      await enter("run-shop-full");
      const top = await clicks("shop-raise-2", 6);
      expect(top).toBe("Pint Money is at its top level");
      expect(await held()).toEqual({
        upgrades: full.upgrades,
        levels: { ...full.levels, "pint-money": 3 },
      });

      // A sold offer is gone, and of a staple there are only more.
      wait = await enter("run-shop");
      const before = await held();
      const shop = shopOf(await readState(page));
      const offer = shop.offers.find((o) => o.state === "buy");
      if (offer === undefined) throw new Error("there is nothing on the counter to buy");
      await clicks(`shop-buy-${offer.key}`, 6);
      const bought = await held();
      expect(bought.upgrades).toHaveLength(before.upgrades.length + 1);
      await enter("run-shop");
      const staple = shop.staples.find((s) => s.state === "buy");
      await clicks(`shop-buy-${staple?.key}`, 6);
      const more = (await held()).upgrades.slice(before.upgrades.length);
      expect(more.length).toBeGreaterThan(0);
      expect(new Set(more)).toEqual(new Set([staple?.item.staple]));
    });
  }

  for (const way of ["gamepad", "Enter"] as const) {
    test(`quick presses on Raise with ${way} raise that upgrade, and never reach Pawn`, async ({
      page,
    }) => {
      const { press, wait } = await openForPresses(page, way, 400, "run-shop-full");
      const before = (await readState(page)).run;
      await page.getByTestId("shop-raise-2").focus();
      await look(page);
      for (const level of [2, 3, 3, 3]) {
        await press();
        await wait(100);
        const { run } = await readState(page);
        expect(run?.levels).toEqual({ ...before?.levels, "pint-money": level });
        expect(run?.upgrades).toEqual(before?.upgrades);
        // At the top level it stays there, so that the next press isn't on something else.
        expect(await focused(page)).toBe("shop-raise-2");
      }
      // Pawn asks. The next press is too soon, and the one after that is the answer.
      await page.getByTestId("shop-sell-2").focus();
      await look(page);
      await wait(400);
      await press();
      await expect(page.getByTestId("shop-sell-2")).toContainText("Sure?");
      await wait(100);
      await press();
      expect((await readState(page)).run?.upgrades).toEqual(before?.upgrades);
      await wait(400);
      await press();
      expect((await readState(page)).run?.upgrades).toEqual(
        before?.upgrades.filter((id) => id !== "pint-money"),
      );
    });
  }

  test("forgets that Pawn was pressed once the player goes elsewhere", async ({ page }) => {
    const { press, wait } = await openForPresses(page, "Enter", 400, "run-shop-full");
    const { upgrades } = (await readState(page)).run ?? {};
    const pawn = page.getByTestId("shop-sell-1");
    const asks = async (): Promise<void> => {
      await expect(pawn).toHaveAccessibleName(/^Press again to pawn Wide Lane for /);
    };
    const forgot = async (): Promise<void> => {
      await expect(pawn).toHaveAccessibleName(/^Pawn Wide Lane for /);
      expect((await readState(page)).run?.upgrades).toEqual(upgrades);
      await wait(1000);
    };
    // The pointer leaves the button.
    await pawn.click();
    await asks();
    await page.mouse.move(5, 5);
    await forgot();
    // The focus goes on.
    await pawn.focus();
    await press();
    await asks();
    await page.keyboard.press("ArrowLeft");
    await forgot();
    // Another one is asked about.
    await pawn.focus();
    await press();
    await asks();
    await wait(400);
    await page.getByTestId("shop-sell-0").click();
    await forgot();
    // Something else is done.
    await pawn.focus();
    await press();
    await asks();
    await page.keyboard.press("KeyR");
    await advance(page, 20);
    await forgot();
  });

  test("a double click as slow as the system still takes one buys once", async ({ page }) => {
    const { wait } = await openForPresses(page, "gamepad");
    const upgrades = async () => (await readState(page)).run?.upgrades.length ?? 0;
    const before = await upgrades();
    const staple = shopOf(await readState(page)).staples.find((s) => s.state === "buy");
    await page.getByTestId(`shop-buy-${staple?.key}`).hover();
    const click = async (clickCount: number): Promise<void> => {
      await page.mouse.down({ clickCount });
      await page.mouse.up({ clickCount });
      await advance(page, 20);
      await wait(450);
    };
    await click(1);
    await click(2);
    expect(await upgrades()).toBe(before + 1);
    await click(3);
    expect(await upgrades()).toBe(before + 2);
  });

  for (const way of ["gamepad", "Enter"] as const) {
    test(`the second press with ${way} does nothing, wherever the first has moved the focus`, async ({
      page,
    }) => {
      const { press, wait } = await openForPresses(page, way);
      const state = async () => {
        const now = await readState(page);
        return { upgrades: now.run?.upgrades ?? [], gold: shopOf(now).gold };
      };
      const before = await state();
      const offer = shopOf(await readState(page)).offers.find((o) => o.state === "buy");
      if (offer === undefined) throw new Error("there is nothing on the counter to buy");
      const button = `shop-buy-${offer.key}`;
      await page.getByTestId(button).focus();
      await look(page);
      await press();
      const bought = await state();
      expect(bought.upgrades).toHaveLength(before.upgrades.length + 1);
      // It is sold out, so another button has the focus now.
      const next = await focused(page);
      expect(next).toMatch(/^shop-/);
      expect(next).not.toBe(button);
      await wait(50);
      await press();
      expect(await state()).toEqual(bought);
      expect((await readState(page)).run?.screen).toBe("shop");
      // Later it is a press of its own.
      await wait(400);
      await press();
      const after = await readState(page);
      expect([after.run?.screen, after.run?.upgrades]).not.toEqual(["shop", bought.upgrades]);
    });
  }

  for (const [way, move] of [
    ["gamepad", PAD.left],
    ["Enter", "ArrowLeft"],
    ["Enter", "Tab"],
  ] as const) {
    test(`a quick press with ${way} counts once the player has moved the focus with ${move === PAD.left ? "its arrows" : move}`, async ({
      page,
    }) => {
      const { press, wait } = await openForPresses(page, way);
      const upgrades = async () => (await readState(page)).run?.upgrades.length ?? 0;
      const levels = async () => (await readState(page)).run?.levels;
      const before = await upgrades();
      const raised = await levels();
      await page.getByTestId("shop-buy-3").focus();
      await look(page);
      await press();
      expect(await upgrades()).toBe(before + 1);
      await wait(100);
      if (typeof move === "number") await tap(page, move);
      else await page.keyboard.press(move);
      await look(page);
      // Whatever it moved to: the next item on tap, or an upgrade to raise.
      const id = (await focused(page)) ?? "";
      expect(id).toMatch(/^shop-(buy|raise)-/);
      await wait(100);
      await press();
      if (id.startsWith("shop-raise")) expect(await levels()).not.toEqual(raised);
      else expect(await upgrades()).toBe(before + 2);
      // The accidental second press after that one still does nothing.
      const after = await upgrades();
      await wait(50);
      await press();
      expect(await upgrades()).toBe(after);
    });
  }

  for (const way of ["a digit", "the mouse", "Enter", "Enter on Continue"] as const) {
    test(`a press the shop didn't hear yet isn't the first of a double press, with ${way}`, async ({
      page,
    }) => {
      const { press, wait } = await openForPresses(page, "Enter", 150);
      const shown = async () => {
        const { run } = await readState(page);
        return { screen: run?.screen, upgrades: run?.upgrades };
      };
      const before = await shown();
      const offer = shopOf(await readState(page)).offers.find((o) => o.state === "buy");
      const buy = page.getByTestId(`shop-buy-${offer?.key}`);
      const go = async (): Promise<void> => {
        if (way === "a digit") await page.keyboard.press(`Digit${offer?.key}`);
        else if (way === "the mouse") await buy.click();
        else {
          await (way === "Enter" ? buy : page.getByTestId("shop-continue")).focus();
          await press();
        }
      };
      await go();
      expect(await shown()).toEqual(before);
      await advance(page, 200);
      await wait(200);
      await go();
      expect(await shown()).not.toEqual(before);
    });
  }

  test("Continue isn't pressed by the second press that the first has moved there", async ({
    page,
  }) => {
    const { press, wait } = await openForPresses(page, "gamepad");
    await page.getByTestId("shop-reroll").focus();
    await press();
    await page.getByTestId("shop-continue").focus();
    await wait(50);
    await press();
    expect((await readState(page)).run?.screen).toBe("shop");
    await press();
    expect((await readState(page)).run?.screen).not.toBe("shop");
  });

  test("Enter held on Reroll rerolls once", async ({ page }) => {
    const { wait } = await openForPresses(page, "Enter");
    const { gold } = shopOf(await readState(page));
    await page.getByTestId("shop-reroll").focus();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.down("Enter");
      await look(page);
      await wait(400);
    }
    await page.keyboard.up("Enter");
    expect(shopOf(await readState(page)).gold).toBe(gold - reroll(0));
  });

  test("raises an upgrade the player has with every slot taken, and pawns it for half of it all", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-shop-full", "1"));
    await waitForReady(page);
    // The shop ignores its buttons for a moment once it is on show.
    await advance(page, 400);
    const before = await readState(page);
    expect(before.run?.upgrades).toEqual([
      "danger-money",
      "wide-lane",
      "pint-money",
      "follow-your-nose",
    ]);
    const gold = shopOf(before).gold;

    // The counter has no slot for anything, and nothing the player has.
    const offers = page.getByTestId("shop-offers").locator(":scope > *");
    for (const offer of await offers.all()) {
      await expect(offer.getByRole("button")).toBeDisabled();
      await expect(offer.getByRole("button")).toContainText("Slots full");
      await expect(offer).not.toContainText(/Pint Money|Wide Lane|Follow Your Nose/);
    }
    const raised = price("pint-money", 2);
    const raise = page.getByRole("button", {
      name: `Raise Pint Money to level 2 for ${raised} gold`,
    });
    await expect(raise).toHaveText(`Raise${raised}`);
    // One without levels has nothing to raise.
    await expect(page.getByTestId("shop-owned-0").getByRole("button")).toHaveCount(1);
    // Every price is a coin with the number, never the word.
    await expect(page.locator(".hud-shop .hud-price .hud-coin")).toHaveCount(13);
    await expect(page.getByTestId("shop")).not.toContainText(/\d+ gold(?! )/);

    // While the pointer is there, the row says what the next level does, and keeps its size.
    const row = page.getByTestId("shop-owned-2");
    const [now, next] = [GAME_CONTENT.get("pint-money").description, levelText("pint-money", 2)];
    const size = await row.boundingBox();
    await expect(row.getByText(now)).toBeVisible();
    await expect(row.getByText(next)).toBeHidden();
    await raise.hover();
    await expect(row.getByText(next)).toBeVisible();
    await expect(row.getByText("Level 2 of 3")).toBeVisible();
    await expect(row.getByText(now)).toBeHidden();
    await expect(raise).toHaveAccessibleDescription(next);
    expect(await row.boundingBox()).toEqual(size);
    await page.mouse.move(5, 5);
    await expect(row.getByText(now)).toBeVisible();

    // It goes up in the slot it has, and says what it does now.
    await raise.click();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - raised));
    await expect(page.getByTestId("shop-slots")).toHaveText("Your dart case · 4 of 4 slots");
    await page.mouse.move(5, 5);
    await expect(row.getByText("Level 2 of 3")).toBeVisible();
    await expect(row.getByText(next)).toBeVisible();
    expect((await readState(page)).run?.levels).toEqual({ "wide-lane": 2, "pint-money": 2 });

    // Two of the Double Act and two of the Kitty: their first bonuses are in force.
    const set = (id: string) => page.getByTestId(`shop-set-${id}`);
    await expect(set("double")).toContainText("2 of 4");
    await expect(set("double").locator('[data-active="true"]')).toHaveCount(1);
    await expect(set("gold")).toContainText("2 of 4");
    await expect(set("treble").locator('[data-active="true"]')).toHaveCount(0);

    // Part of what both levels cost comes back, and both sets are one short.
    const back = refund("pint-money", 2);
    await page.getByRole("button", { name: `Pawn Pint Money for ${back} gold` }).click();
    await page.waitForTimeout(600);
    await page.getByRole("button", { name: `Press again to pawn Pint Money for ${back}` }).click();
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - raised + back));
    await expect(set("double")).toContainText("1 of 4");
    await expect(set("gold")).toContainText("1 of 4");
    await expect(page.getByTestId("shop-slots")).toHaveText("Your dart case · 3 of 4 slots");
    expect((await readState(page)).run?.levels).toEqual({ "wide-lane": 2 });
  });

  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [800, 600],
    [600, 900],
  ] as const) {
    test(`says that a full set is out of reach with three slots, and fits ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("run-shop-three-slots", "1"));
      await waitForReady(page);
      await expect(page.getByTestId("shop-slots")).toHaveText("Your dart case · 2 of 3 slots");
      const sets = page.getByTestId("shop-sets").locator(":scope > *");
      await expect(sets).toHaveCount(6);
      for (const set of await sets.all()) {
        const bonuses = set.locator(".hud-set-bonus");
        await expect(bonuses.nth(0)).toHaveAttribute("data-fits", "true");
        await expect(bonuses.nth(0)).not.toContainText("Out of reach");
        await expect(bonuses.nth(1)).toHaveAttribute("data-fits", "false");
        await expect(bonuses.nth(1)).toContainText("Out of reach: you have 3 slots");
        await expect(set.locator(".hud-set-pip")).toHaveCount(2);
        await expect(set.locator(".hud-set-count")).toHaveText(/^[0-2] of 2$/);
      }
      await expect(page.getByTestId("shop-sets-label")).toHaveText("Sets · own 2 of a kind");
      expect(await shopFit(page)).toEqual(FITS);
    });
  }

  test("has every set within reach with four slots", async ({ page }) => {
    await page.goto(scenarioUrl("run-shop-full", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("shop-sets")).not.toContainText("Out of reach");
    await expect(page.getByTestId("shop-sets-label")).toHaveText("Sets · own 2 or 4 of a kind");
  });

  // The whole shop is on one screen in every window the game is checked in, even with the wordiest
  // upgrades the game has on the counter and in the case.
  for (const { width, height, scrolls } of [
    { width: 1280, height: 720, scrolls: false },
    { width: 1280, height: 800, scrolls: false },
    // The squarer windows may scroll with the longest texts, with Continue still in reach.
    { width: 1024, height: 768, scrolls: true },
    { width: 800, height: 600, scrolls: true },
    { width: 600, height: 900, scrolls: false },
  ]) {
    test(`fits a ${width}×${height} window with a full case and the longest texts`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("run-shop-full", "1"));
      await waitForReady(page);
      expect(await shopFit(page), "as it is").toEqual(FITS);
      // An owned upgrade has two lines for what it does, at any level, and none loses its last words,
      // with room to spare for a system that draws the font a little wider.
      const clipped = await page.evaluate(
        ({ texts, slack }) => {
          const line = document.querySelector<HTMLElement>(".hud-owned-text");
          if (line === null) throw new Error("no owned upgrade is on show");
          line.style.width = `${line.clientWidth - slack}px`;
          const cut = texts.filter((text) => {
            line.textContent = text;
            return line.scrollHeight > line.clientHeight + 1;
          });
          line.style.width = "";
          return cut;
        },
        { texts: DESCRIPTIONS, slack: TEXT_SLACK_PX },
      );
      expect(clipped, "descriptions cut off in the case").toEqual([]);
      await page.evaluate(
        ({ name, text }) => {
          const all = (selector: string) => document.querySelectorAll(`.hud-shop ${selector}`);
          // Time is frozen, so the HUD doesn't draw over what is set here before it is measured.
          for (const e of all(".hud-shop-offers .hud-offer-name")) e.textContent = name;
          for (const e of all(".hud-shop-offers .hud-offer-text")) e.textContent = text;
          for (const e of all(".hud-owned-name")) e.textContent = name;
          for (const e of all(".hud-owned-text")) e.textContent = text;
        },
        { name: longest("name"), text: longest("description") },
      );
      const fit = await shopFit(page);
      expect(fit, "with the longest texts").toEqual(scrolls ? { ...FITS, down: fit.down } : FITS);
    });
  }
});

/**
 * How much narrower than its row, in pixels, a description must still fit: the same font comes out a
 * few pixels wider or narrower from one system to the next.
 */
const TEXT_SLACK_PX = 12;

/** What every upgrade says it does, at each of its levels. */
const DESCRIPTIONS = UPGRADE_CONTENT.flatMap((d) => [
  d.description,
  ...(d.levels ?? []).map((level) => level.description),
]);

/** What the upgrade `id` does at `level`, from 2. */
function levelText(id: string, level: number): string {
  const found = GAME_CONTENT.get(id).levels?.[level - 2];
  if (found === undefined) throw new Error(`${id} has no level ${level}`);
  return found.description;
}

/** The longest `field` of the upgrades the counter rolls. */
function longest(field: "name" | "description"): string {
  return UPGRADE_CONTENT.map((d) => d[field]).reduce((a, b) => (b.length > a.length ? b : a));
}

interface ShopFit {
  /** How far the shop's card scrolls down, and how far across. */
  readonly down: number;
  readonly across: number;
  /** What sticks out of its box or the window, or lies over something else. */
  readonly problems: readonly string[];
}

const FITS: ShopFit = { down: 0, across: 0, problems: [] };

/** How the shop fits its window. */
async function shopFit(page: Page): Promise<ShopFit> {
  return page.evaluate(() => {
    const card = document.querySelector(".hud-shop-card");
    if (card === null) throw new Error("the shop isn't on show");
    const problems: string[] = [];
    const name = (e: Element) => `${e.className}: ${e.textContent?.slice(0, 30)}`;
    for (const e of card.querySelectorAll("*")) {
      if (e instanceof HTMLElement && e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) {
        problems.push(`too wide, ${name(e)}`);
      }
    }
    // The boxes that must keep clear of each other: the items, the rows, the sets and the buttons,
    // and inside a card or a row its button and the texts. The gear stays clear of the buttons.
    const clear = (group: readonly Element[]): void => {
      const boxes = group.map((e) => ({ e, b: e.getBoundingClientRect() }));
      for (const [i, { e, b }] of boxes.entries()) {
        for (const other of boxes.slice(i + 1)) {
          const o = other.b;
          const across = Math.min(b.right, o.right) - Math.max(b.left, o.left);
          const down = Math.min(b.bottom, o.bottom) - Math.max(b.top, o.top);
          if (across > 1 && down > 1) problems.push(`${name(e)} over ${name(other.e)}`);
        }
      }
    };
    const all = (selector: string, root: Element | Document = card) => [
      ...root.querySelectorAll(selector),
    ];
    clear(all(".hud-offer, .hud-owned, .hud-set"));
    clear([...all(".hud-offer, .hud-owned, .hud-shop-foot button"), ...all(".hud-gear", document)]);
    for (const item of all(".hud-offer")) clear([...item.children]);
    for (const row of all(".hud-owned")) {
      const parts = all(
        ".hud-owned-name, .hud-owned-level, .hud-owned-text, .hud-trait, button",
        row,
      );
      // What the next level does is in the same place, and hidden.
      clear(parts.filter((e) => getComputedStyle(e).visibility === "visible"));
    }
    // Continue is on screen without scrolling.
    const way = card.querySelector('[data-testid="shop-continue"]')?.getBoundingClientRect();
    const edge = Math.min(window.innerHeight, card.getBoundingClientRect().bottom);
    if (way === undefined || way.bottom > edge) problems.push("Continue is out of reach");
    return {
      down: card.scrollHeight - card.clientHeight,
      across: card.scrollWidth - card.clientWidth,
      problems,
    };
  });
}
