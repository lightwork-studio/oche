import { characterOf } from "../src/core/content/cast";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { autoplayInput } from "../src/core/run/autoplay";
import { drawChoice } from "../src/core/run/choice";
import { awaitsChoice } from "../src/core/run/run";
import { encodeRunSave } from "../src/core/run/save";
import { startRunSession } from "../src/core/run/session";
import { RUN_SLOT } from "../src/platform/run-save";
import { slotFiles } from "../src/platform/save-slot";
import { SAVE_KEY_PREFIX } from "../src/platform/storage";
import { cardReward, twistLine } from "./content";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/**
 * Past the time the cards and the shop ignore a press once they are on show (`CHOICE_GUARD_MS`
 * and `SCREEN_GUARD_MS`, 300 ms).
 */
const GUARD_MS = 400;

/**
 * A save of a run in the shop before its fourth leg, the first with opponent cards: the test
 * player's run on the first seed it wins three legs on and is offered a short leg after them, leaving
 * each earlier shop at once.
 */
function shopBeforeCards(): string {
  for (let n = 0; n < 200; n++) {
    const seed = `choice-flow-${n}`;
    if (drawChoice(PLACEHOLDER_LADDER, seed, 3)?.riskier.twist.id !== "short-leg") continue;
    const session = startRunSession(seed, { ladder: PLACEHOLDER_LADDER });
    for (let i = 0; i < 200_000 && session.run.status === "playing"; i++) {
      if (session.run.shop !== null && awaitsChoice(session.run)) {
        return encodeRunSave(session.save());
      }
      if (session.between) {
        session.nextLeg();
        continue;
      }
      session.step(autoplayInput(session), 1000 / 60);
    }
  }
  throw new Error("no seed wins its first three legs");
}

test.describe("the opponent choice", () => {
  test("picking the riskier card by mouse plays its opponent at 301, with the twist shown", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-choice", "1"));
    await waitForReady(page);
    const before = await readState(page);
    expect(before.run).toMatchObject({ leg: 3, screen: "choice", choice: { picked: null } });
    await expect(page.getByTestId("screen-title")).toHaveText("Who's up next?");
    await expect(page.getByTestId("run-leg")).toHaveText("Leg 4 of 13");

    const riskier = page.getByTestId("card-riskier");
    await expect(riskier).toBeVisible();
    await expect(page.getByTestId("card-riskier-opponent")).toHaveText("Nell");
    await expect(page.getByTestId("card-riskier-twist")).toHaveText("Short Leg");
    await expect(page.getByTestId("card-riskier-twist-detail")).toHaveText("301 to start");
    await expect(page.getByTestId("card-riskier-reward")).toHaveText(
      cardReward("riskier", "short-leg"),
    );
    await expect(page.getByTestId("card-safer-opponent")).toHaveText("Bram");
    await expect(page.getByTestId("card-safer-twist-detail")).toHaveText(
      twistLine("bounty-segment", { segment: 15 }),
    );
    // No twist is in force until a card is picked.
    await expect(page.getByTestId("twist")).toBeHidden();

    await advance(page, GUARD_MS);
    await riskier.click();
    await advance(page, 50);
    const { run, game } = await readState(page);
    if (run === null || game === null) throw new Error("the page shows no run");
    expect(run).toMatchObject({
      leg: 3,
      screen: null,
      opponent: "Nell",
      twist: "short-leg",
      choice: { picked: "riskier" },
      saved: { ok: true },
    });
    // The leg starts at 301, and the click that picked the card threw no dart.
    expect(game.scores).toEqual([301, 301]);
    expect(game.darts).toEqual([]);
    expect(game.phase).toBe("aiming");
    await expect(page.getByTestId("run-screen")).toBeHidden();
    await expect(page.getByTestId("score-0")).toHaveText("301");
    await expect(page.getByTestId("twist")).toBeVisible();
    await expect(page.getByTestId("twist-name")).toHaveText("Short Leg");
    await expect(page.getByTestId("twist-detail")).toHaveText("301 to start");
  });

  test("the keyboard picks a card too", async ({ page }) => {
    await page.goto(scenarioUrl("run-choice", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("card-safer")).toBeVisible();
    // A press as the cards come up was meant for the screen before them: it picks nothing.
    await page.keyboard.press("Digit2");
    await advance(page, 50);
    expect((await readState(page)).run).toMatchObject({
      screen: "choice",
      choice: { picked: null },
    });
    await advance(page, GUARD_MS);
    await page.keyboard.press("Digit2");
    await advance(page, 50);
    const { run, game } = await readState(page);
    if (run === null || game === null) throw new Error("the page shows no run");
    expect(run).toMatchObject({ screen: null, opponent: "Bram", twist: "bounty-segment" });
    expect(game.scores).toEqual([501, 501]);
    expect(game.darts).toEqual([]);
    await expect(page.getByTestId("twist-name")).toHaveText("Side Bet");
  });

  test("after a won leg the shop comes first, then the cards, then the picked leg", async ({
    page,
  }) => {
    // Three legs played in Node, a page load and a new leg's AI fitted, which can take a while on
    // CI's software WebGL.
    test.setTimeout(90_000);
    const save = shopBeforeCards();
    await page.addInitScript(([key, text]) => window.localStorage.setItem(key, text), [
      `${SAVE_KEY_PREFIX}${slotFiles(RUN_SLOT).save}`,
      save,
    ] as const);
    await page.goto("/?seed=choice-flow-e2e");
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({
      leg: 3,
      screen: "title",
      canContinue: true,
    });
    await expect(page.getByTestId("title-resume")).toHaveText(
      "Saved run: In the shop, before leg 4 of 13 at The Harbour Bar.",
    );
    await page.getByTestId("continue-run").click();
    // The shop ignores its buttons for a moment once it is on show, like the cards.
    await advance(page, GUARD_MS);

    // The shop, with the next leg's opponent still to choose.
    await expect(page.getByTestId("shop")).toBeVisible();
    await expect(page.getByTestId("shop-line")).toHaveText(
      "Before leg 4 of 13 at The Harbour Bar, your opponent still to choose.",
    );
    await expect(page.getByTestId("opponent-cards")).toBeHidden();
    await page.getByTestId("shop-continue").click();
    await advance(page, 20);

    // Then the cards, with the shop closed and saved so.
    await expect(page.getByTestId("shop")).toBeHidden();
    await expect(page.getByTestId("screen-title")).toHaveText("Who's up next?");
    const cards = await readState(page);
    expect(cards.run).toMatchObject({ screen: "choice", shop: null, choice: { picked: null } });
    await advance(page, GUARD_MS);
    await page.getByTestId("card-riskier").click();
    await advance(page, 50);
    const { run, game } = await readState(page);
    if (run === null || game === null) throw new Error("the page shows no run");
    expect(run).toMatchObject({ leg: 3, screen: null, choice: { picked: "riskier" } });
    expect(run.opponent).toBe(characterOf(cards.run?.choice?.riskier.opponent ?? "").name);
    expect(game.scores).toEqual([301, 301]);
    expect(game.darts).toEqual([]);
    await expect(page.getByTestId("twist")).toBeVisible();
  });
});
