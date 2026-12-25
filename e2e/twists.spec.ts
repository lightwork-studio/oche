import { GAME_CONTENT } from "../src/core/content/game";
import { twistDetail } from "../src/core/content/twists";
import { twistLine } from "./content";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/** Every twist's name, detail line and text, with the widest numbers a leg gives them. */
const TWIST_TEXTS = GAME_CONTENT.ofKind("twist").map((def) => ({
  name: def.name,
  // A two-digit segment for Side Bet, and Closing Time's clock with a fraction in it.
  detail: twistDetail(def, def.id === "bounty-segment" ? { segment: 20 } : {}, 13_600),
  text: def.description,
}));

// Two of the rule twists as the player meets them: what the HUD says is in force, and that the leg
// is played that way. `scenarios.spec.ts` draws one of each, and the unit tests cover the rules.
test.describe("a leg's rule twist", () => {
  // A page load and a leg's AI fitted, which can take a while on CI's software WebGL.
  test.describe.configure({ timeout: 90_000 });

  test("Winner Stays On is named in the HUD, and a big visit throws again", async ({ page }) => {
    await page.goto(scenarioUrl("twist-stay-on", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("twist")).toBeVisible();
    await expect(page.getByTestId("twist-name")).toHaveText("Winner Stays On");
    await expect(page.getByTestId("twist-detail")).toHaveText(twistLine("stay-on"));
    await expect(page.getByTestId("twist").locator("svg")).toHaveAttribute("data-icon", "stay-on");
    // The player's visit is over, and the HUD says that the next one is theirs as well.
    const over = (await readState(page)).game;
    expect(over).toMatchObject({ phase: "visit-over", turn: 0 });
    await expect(page.getByTestId("visit-status")).toHaveText("Throws again", { timeout: 30_000 });
    await advance(page, 1600);
    const next = (await readState(page)).game;
    expect(next).toMatchObject({ phase: "aiming", turn: 0, darts: [] });
    expect(next?.scores).toEqual(over?.scores);
  });

  test("Winner Stays On: the reticle fades while the darts come out, and moves out of sight", async ({
    page,
  }) => {
    // Five looks at a frame, on a software GPU that draws about one a second.
    test.setTimeout(120_000);
    await page.goto(scenarioUrl("twist-stay-on", "1"));
    await waitForReady(page);
    const play = async () => {
      const { game } = await readState(page);
      if (game === null) throw new Error("the page shows no game");
      return game;
    };
    const opacity = async (): Promise<number> => {
      await drawFrame(page);
      const reticle = page.getByTestId("reticle");
      await expect(reticle).toBeVisible();
      return reticle.evaluate((e) => Number(getComputedStyle(e).opacity));
    };
    let last = await play();
    expect(last.phase).toBe("visit-over");
    expect(await opacity()).toBe(1);
    // On its way out just before the darts are pulled out.
    await advance(page, 1300);
    const going = await opacity();
    expect(going).toBeGreaterThan(0);
    expect(going).toBeLessThan(1);
    // Gone at the step the next visit's sway takes over, which moves it.
    let moved = 0;
    for (let i = 0; i < 20 && last.phase === "visit-over"; i++) {
      await advance(page, 1000 / 60);
      const now = await play();
      moved = Math.hypot(now.reticle.x - last.reticle.x, now.reticle.y - last.reticle.y);
      last = now;
    }
    expect(last).toMatchObject({ phase: "aiming", turn: 0 });
    expect(moved).toBeGreaterThan(5);
    expect(await opacity()).toBe(0);
    await advance(page, 80);
    const coming = await opacity();
    expect(coming).toBeGreaterThan(0);
    expect(coming).toBeLessThan(1);
    await advance(page, 120);
    expect(await opacity()).toBe(1);
  });

  test("Quiet Night plays a Harbour Bar leg with no hazards on show", async ({ page }) => {
    await page.goto(scenarioUrl("twist-quiet-night", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("twist-name")).toHaveText("Quiet Night");
    await expect(page.getByTestId("twist-detail")).toHaveText(twistLine("quiet-night"));
    await expect(page.getByTestId("hazards")).toBeHidden();
    const { game } = await readState(page);
    expect(game).toMatchObject({ phase: "aiming", spinDeg: 0 });
  });

  for (const { width, height } of [
    { width: 1280, height: 720 },
    { width: 1024, height: 768 },
    { width: 800, height: 600 },
    { width: 600, height: 900 },
  ]) {
    test(`every twist's words fit the opponent cards and the HUD at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("run-choice", "1"));
      await waitForReady(page);
      // Time is frozen, so the HUD doesn't draw over what is set here before it is measured.
      const cards = await page.evaluate((twists) => {
        const found: string[] = [];
        const screen = document.querySelector(".hud-screen-card");
        const cards = [...document.querySelectorAll(".hud-opponent")];
        if (screen === null || cards.length !== 2) throw new Error("the cards aren't on show");
        for (const { name, detail, text } of twists) {
          for (const card of cards) {
            const set = (selector: string, words: string): void => {
              const e = card.querySelector(selector);
              if (e === null) throw new Error(`the card has no ${selector}`);
              e.textContent = words;
            };
            set(".hud-opponent-twist-name > :last-child", name);
            set(".hud-opponent-twist-detail", detail);
            set(".hud-opponent-twist-text", text);
          }
          for (const card of cards) {
            // A card cuts off what it has no room for.
            const over = Math.max(
              card.scrollHeight - card.clientHeight,
              card.scrollWidth - card.clientWidth,
            );
            if (over > 1) found.push(`${name}: ${over} px cut off in its card`);
          }
          const box = screen.getBoundingClientRect();
          if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) {
            found.push(`${name}: the cards leave the window`);
          }
        }
        return found;
      }, TWIST_TEXTS);
      expect(cards).toEqual([]);

      await page.goto(scenarioUrl("twist-head-start", "1"));
      await waitForReady(page);
      await expect(page.getByTestId("twist")).toBeVisible();
      const hud = await page.evaluate((twists) => {
        const found: string[] = [];
        const get = (id: string): Element => {
          const e = document.querySelector(`[data-testid="${id}"]`);
          if (e === null) throw new Error(`the HUD has no ${id}`);
          return e;
        };
        const [panel, title, line] = [get("twist"), get("twist-name"), get("twist-detail")];
        const others = ["run-bar", "hazards", "turn", "scoreboard", "visit", "economy"];
        for (const { name, detail } of twists) {
          title.textContent = name;
          line.textContent = detail;
          const box = panel.getBoundingClientRect();
          for (const e of [title, line]) {
            const range = document.createRange();
            range.selectNodeContents(e);
            const words = range.getBoundingClientRect();
            const inside =
              words.left >= box.left &&
              words.right <= box.right &&
              words.top >= box.top &&
              words.bottom <= box.bottom;
            if (!inside) found.push(`${name}: "${e.textContent}" leaves the panel`);
            const rows = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
            if (rows !== 1) found.push(`${name}: "${e.textContent}" takes ${rows} rows`);
          }
          if (box.left < 0 || box.right > innerWidth) found.push(`${name}: leaves the window`);
          for (const id of others) {
            const other = get(id).getBoundingClientRect();
            const [w, h] = [
              Math.min(box.right, other.right) - Math.max(box.left, other.left),
              Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top),
            ];
            if (w > 0 && h > 0) found.push(`${name}: the twist lies over ${id}`);
          }
        }
        return found;
      }, TWIST_TEXTS);
      expect(hud).toEqual([]);
    });
  }
});
