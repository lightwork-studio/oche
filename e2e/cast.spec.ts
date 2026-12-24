import type { Page } from "@playwright/test";
import { type BanterEvent, CAST, CAST_LIMITS, characterOf } from "../src/core/content/cast";
import { NOTICES } from "../src/ui/hud-model";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/** The words of `text` are one of `id`'s lines for `event`. */
function expectLine(text: string | undefined, id: string, event: BanterEvent): void {
  expect(characterOf(id).banter[event]).toContain(text);
}

/** Steps the page until `event` is said, for at most `ms`, and gives the line. */
async function untilSaid(page: Page, event: BanterEvent, ms: number): Promise<string> {
  const text = await page.evaluate(
    ([event, ms]) => {
      const hook = window.__oche;
      if (!hook) throw new Error("no test hook on this page");
      for (let t = 0; t < ms; t += 100) {
        const { banter } = hook.state();
        if (banter?.event === event && banter.enter === 1) return banter.text;
        hook.advance(100);
      }
      return null;
    },
    [event, ms] as const,
  );
  if (text === null) throw new Error(`nothing was said about ${event} within ${ms} ms`);
  return text;
}

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

async function boxOf(page: Page, testId: string): Promise<Box> {
  const box = await page.getByTestId(testId).boundingBox();
  if (box === null) throw new Error(`${testId} isn't on screen`);
  return box;
}

const overlap = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe("the cast", () => {
  test("every portrait has a silhouette of its own, even as small as on the plate", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("cast-gallery", "1"));
    await waitForReady(page);
    // Each portrait without its backdrop, filled black, 64 pixels wide: the share of pixels in
    // which two of them differ, out of those either of them covers.
    const { covered, pairs } = await page.evaluate(async () => {
      const size = 64;
      const masks: { id: string; mask: boolean[] }[] = [];
      for (const svg of document.querySelectorAll<SVGSVGElement>("svg[data-portrait]")) {
        const copy = svg.cloneNode(true) as SVGSVGElement;
        copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
        copy.setAttribute("width", String(size));
        copy.setAttribute("height", String(size));
        for (const path of copy.querySelectorAll("path")) {
          if (path.dataset.layer === "backdrop") path.remove();
          if (path.getAttribute("fill") !== "none") path.setAttribute("fill", "#000");
          if (path.hasAttribute("stroke")) path.setAttribute("stroke", "#000");
        }
        const image = new Image();
        image.src = `data:image/svg+xml,${encodeURIComponent(copy.outerHTML)}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2D context");
        ctx.drawImage(image, 0, 0);
        const { data } = ctx.getImageData(0, 0, size, size);
        const mask = Array.from({ length: size * size }, (_, i) => (data[i * 4 + 3] ?? 0) > 127);
        masks.push({ id: svg.dataset.portrait ?? "", mask });
      }
      const count = (mask: boolean[]) => mask.filter(Boolean).length / mask.length;
      return {
        covered: masks.map((m) => ({ id: m.id, share: count(m.mask) })),
        pairs: masks.flatMap((a, i) =>
          masks.slice(i + 1).map((b) => {
            const either = a.mask.filter((on, p) => on || b.mask[p]).length;
            const differ = a.mask.filter((on, p) => on !== b.mask[p]).length;
            return { who: `${a.id} and ${b.id}`, share: differ / either };
          }),
        ),
      };
    });
    expect(covered.map((c) => c.id)).toEqual([...CAST.keys()]);
    // The whole cast fits the window, so the gallery's shot shows everybody.
    for (const id of CAST.keys()) {
      await expect(page.getByTestId(`portrait-${id}`)).toBeInViewport({ ratio: 1 });
    }
    for (const { id, share } of covered) {
      expect(share, `${id} fills a fair part of the frame`).toBeGreaterThan(0.3);
      expect(share, `${id} leaves some of the backdrop`).toBeLessThan(0.8);
    }
    expect(pairs).toHaveLength((CAST.size * (CAST.size - 1)) / 2);
    const closest = pairs.reduce((a, b) => (b.share < a.share ? b : a));
    expect(closest.share, `${closest.who} are the closest`).toBeGreaterThan(0.08);
  });

  test("the opponent cards show who is on them, and the one picked is beside the leg", async ({
    page,
  }) => {
    // A software GPU can take a while to draw the Harbour Bar for the first time.
    test.setTimeout(60_000);
    await page.goto(scenarioUrl("run-choice", "1"));
    await waitForReady(page);
    for (const [risk, id] of [
      ["riskier", "net-mender"],
      ["safer", "deckhand"],
    ] as const) {
      const { name, role, about } = characterOf(id);
      const face = page.getByTestId(`card-${risk}-portrait`).locator("svg");
      await expect(face).toBeVisible();
      await expect(face).toHaveAttribute("data-portrait", id);
      await expect(page.getByTestId(`card-${risk}-opponent`)).toHaveText(name);
      await expect(page.getByTestId(`card-${risk}-role`)).toHaveText(role);
      await expect(page.getByTestId(`card-${risk}-about`)).toHaveText(about);
    }
    // The cards are the opponents' place: nobody sits beside the leg yet.
    await expect(page.getByTestId("rival")).toBeHidden();
    await advance(page, 400);
    await page.getByTestId("card-safer").click();
    await advance(page, 50);
    await expect(page.getByTestId("rival")).toBeVisible();
    await expect(page.getByTestId("rival-name")).toHaveText("Bram");
    await expect(page.getByTestId("rival-role")).toHaveText("The deckhand");
    await expect(page.getByTestId("rival-portrait").locator("svg")).toHaveAttribute(
      "data-portrait",
      "deckhand",
    );
    // Nobody speaks before anything has happened.
    await expect(page.getByTestId("banter")).toBeHidden();
  });

  test("the opponent answers a good visit and a bust for a moment, and has the last word on a loss", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.goto(scenarioUrl("leg-banter", "1"));
    await waitForReady(page);
    const line = page.getByTestId("banter");
    await expect(line).toBeHidden();

    // The player's 180.
    const visit = await untilSaid(page, "yourGoodVisit", 4000);
    expectLine(visit, "piste-basher", "yourGoodVisit");
    await expect(line).toBeVisible();
    await expect(line).toHaveText(visit);
    await expect(page.getByTestId("rival-name")).toHaveText("Berta");
    await advance(page, 4000);
    expect((await readState(page)).banter?.event).not.toBe("yourGoodVisit");

    // The player busts on 121 with the second dart of their second visit.
    const bust = await untilSaid(page, "yourBust", 6000);
    expectLine(bust, "piste-basher", "yourBust");
    expect((await readState(page)).game?.scores[0]).toBe(121);
    await expect(line).toHaveText(bust);

    // Then checks it out: the last word is on the result card, and stays.
    const lost = await untilSaid(page, "lose", 14_000);
    expectLine(lost, "piste-basher", "lose");
    await advance(page, 10_000);
    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.getByTestId("result-title")).toHaveText("Leg won");
    await expect(page.getByTestId("last-word")).toBeVisible();
    await expect(page.getByTestId("last-word-text")).toHaveText(lost);
    await expect(page.getByTestId("last-word-portrait").locator("svg")).toHaveAttribute(
      "data-portrait",
      "piste-basher",
    );
    // The plate and its line make way for the card, and the rematch starts without a word.
    await expect(page.getByTestId("rival")).toBeHidden();
    // The card ignores a press in its first moment.
    await advance(page, 400);
    await page.getByTestId("result-action").click();
    await advance(page, 100);
    await expect(page.getByTestId("rival")).toBeVisible();
    await expect(line).toBeHidden();
    expect((await readState(page)).banter).toBeNull();
  });

  test("the opponent has the last word on a win too, and the same seed says the same", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const words: string[] = [];
    for (let load = 0; load < 2; load++) {
      await page.goto(scenarioUrl("leg-lost", "16"));
      await waitForReady(page);
      await advance(page, 3600);
      await expect(page.getByTestId("result-title")).toHaveText("Leg lost");
      words.push(await page.getByTestId("last-word-text").innerText());
    }
    expectLine(words[0], "regular", "win");
    expect(words[1]).toBe(words[0]);
  });

  test("the plate and the longest line stay clear of the board, the scores, the timer, the controls and the notice about the save", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // The widest checkout route makes the left column as tall as it gets outside a run.
    await page.goto(scenarioUrl("leg-spare-flight", "1"));
    await waitForReady(page);
    const longest = [...CAST.values()]
      .flatMap((c) => Object.values(c.banter).flat())
      .reduce((a, b) => (b.length > a.length ? b : a));
    expect(longest.length).toBeLessThanOrEqual(CAST_LIMITS.line);
    // As long as a line may be, in words that wrap badly.
    const worst = "Wwwwwwwwwww mmmmmmmmmmm wwwwwwwwwww mmmmmmmmmmm wwwwwwwwwww mm".slice(
      0,
      CAST_LIMITS.line,
    );
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
      [2560, 1080],
      [1280, 800],
      [1100, 720],
      [1080, 720],
      [1024, 768],
      [800, 600],
      [600, 900],
    ] as const) {
      const size = `${width}×${height}`;
      await page.setViewportSize({ width, height });
      await advance(page, 50);
      await expect(page.getByTestId("checkout-hint")).toBeVisible();
      const board = await page.evaluate(() => {
        const hook = window.__oche;
        if (!hook) throw new Error("no test hook on this page");
        // The whole board, numbers and all, not only its scoring rings.
        const [left, top] = [
          hook.boardToViewport({ x: -225, y: 0 }),
          hook.boardToViewport({ x: 0, y: 225 }),
        ];
        const [right, foot] = [
          hook.boardToViewport({ x: 225, y: 0 }),
          hook.boardToViewport({ x: 0, y: -225 }),
        ];
        const [w, h] = [window.innerWidth, window.innerHeight];
        return {
          x: left.x * w,
          y: top.y * h,
          width: (right.x - left.x) * w,
          height: (foot.y - top.y) * h,
        };
      });
      for (const text of [longest, worst]) {
        await page.getByTestId("banter").evaluate((line, words) => {
          (line as HTMLElement).hidden = false;
          (line as HTMLElement).style.setProperty("--enter", "1");
          line.textContent = words;
        }, text);
        for (const mine of ["banter", "rival"]) {
          const box = await boxOf(page, mine);
          expect(box.x, `${mine} at ${size}`).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height, `${mine} at ${size}`).toBeLessThanOrEqual(height);
          expect(overlap(box, board), `${mine} over the board at ${size}`).toBe(false);
          for (const other of ["scoreboard", "visit", "economy", "turn", "settings-button"]) {
            expect(overlap(box, await boxOf(page, other)), `${mine} over ${other} at ${size}`).toBe(
              false,
            );
          }
        }
        // The controls line is as wide as the window, so its words are measured.
        const words = await page.getByTestId("controls-hint").evaluate((hint) => {
          const range = document.createRange();
          range.selectNodeContents(hint);
          const { x, y, width, height } = range.getBoundingClientRect();
          return { x, y, width, height };
        });
        expect(overlap(await boxOf(page, "rival"), words), `the controls at ${size}`).toBe(false);
      }

      // With a notice about the save up, the plate and the line show clear of it or not at all.
      const plate = page.getByTestId("rival-name");
      for (const text of Object.values(NOTICES)) {
        await page.getByTestId("save-notice").evaluate((notice, words) => {
          const line = notice.querySelector("[data-testid=save-notice-text]");
          if (line === null) throw new Error("the notice has no text");
          line.textContent = words;
          (notice as HTMLElement).hidden = false;
        }, text);
        const notice = await boxOf(page, "save-notice");
        for (const mine of ["banter", "rival"]) {
          if (await plate.isVisible()) {
            expect(overlap(notice, await boxOf(page, mine)), `${mine}, "${text}" at ${size}`).toBe(
              false,
            );
          } else {
            await expect(page.getByTestId(mine)).toBeHidden();
          }
        }
        // In a wide window there is room for both.
        if (width / height >= 1.6) await expect(plate).toBeVisible();
        expect(overlap(notice, board), `"${text}" over the board at ${size}`).toBe(false);
      }
      await page.getByTestId("save-notice").evaluate((notice) => {
        (notice as HTMLElement).hidden = true;
      });
      await expect(plate).toBeVisible();
    }
  });
});
