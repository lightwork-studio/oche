import type { Page } from "@playwright/test";
import { CAST } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { quirkDescription } from "../src/core/content/quirks";
import { TEXT_SIZES } from "../src/platform/settings";
import { UI_FONTS } from "../src/ui/fonts";
import { PRODUCTION_PORT } from "./ports";
import { advance, expect, scenarioUrl, stableScreenshot, test, waitForReady } from "./support";

/**
 * How long to wait on the production page. A software GPU, like CI's, can hold the page up for
 * seconds at a time once the game has started, and nothing on the page answers until it is done.
 */
const SLOW_PAGE = { timeout: 30_000 };
/** The limit of a test that waits like that several times over. */
const SLOW_TEST_MS = 120_000;

const longest = (texts: readonly string[]): string =>
  texts.reduce((a, b) => (b.length > a.length ? b : a));

/** The page's font faces with how far each has loaded, as `Family weight status`. */
async function fontFaces(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.fonts, (f) => `${f.family.replaceAll('"', "")} ${f.weight} ${f.status}`),
  );
}

/** Every face of the UI kit, loaded, in the form `fontFaces` reads. */
const ALL_LOADED = UI_FONTS.map((font) => {
  const [, weight, family] = /^(\d+) \S+ "(.+)"$/.exec(font) ?? [];
  return `${family} ${weight} loaded`;
});

/**
 * All the faces the game's page has: the kit's, and the sign's once more. The loading page (`index.html`) declares
 * that one itself, since it shows the game's name before the kit's styles are there. Both are the same file.
 */
const ON_THE_PAGE = [...ALL_LOADED, "Oche Sign 400 loaded"].sort();

type Rgb = readonly [number, number, number];

/** The colour on screen at `at`, in CSS pixels, once any transition has run its course. */
async function pixel(page: Page, at: { x: number; y: number }): Promise<Rgb> {
  const png = (await stableScreenshot(page)).toString("base64");
  return page.evaluate(
    async ({ png, at }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2D context");
      ctx.drawImage(image, -at.x, -at.y);
      const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
      return [r, g, b] as const;
    },
    { png, at },
  );
}

/** The WCAG contrast ratio of two colours. */
function contrast(a: Rgb, b: Rgb): number {
  const luminance = (c: Rgb): number => {
    const [r = 0, g = 0, b = 0] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The parts of a panel, by class, that run past the inside of its padding on the left or right. */
async function overflowing(page: Page, testId: string): Promise<string[]> {
  return page.getByTestId(testId).evaluate((panel) => {
    const style = getComputedStyle(panel);
    const box = panel.getBoundingClientRect();
    const px = (value: string): number => Number.parseFloat(value);
    const left = box.left + px(style.borderLeftWidth) + px(style.paddingLeft);
    const right = box.right - px(style.borderRightWidth) - px(style.paddingRight);
    return Array.from(panel.querySelectorAll("*"))
      .map((e) => ({ name: e.className, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.left < left - 0.5 || r.right > right + 0.5))
      .map(({ name }) => name);
  });
}

test.describe("the UI kit", () => {
  test("loads every one of its fonts from the game itself before the first frame", async ({
    page,
  }) => {
    const requests: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "font") requests.push(r.url());
    });
    // A leg shows no painted sign: the title, the result card and the callout are all hidden. The
    // sign's face is in only because the kit loads every face up front, so the result card or
    // the shop never draws a frame in a fallback font.
    await page.goto(scenarioUrl("leg-hud", "1"));
    await waitForReady(page);
    expect((await fontFaces(page)).sort()).toEqual(ON_THE_PAGE);
    // Each file once, the sign's too.
    expect(requests).toHaveLength(UI_FONTS.length);
    const origin = new URL(page.url()).origin;
    for (const url of requests) {
      expect(new URL(url).origin, url).toBe(origin);
      expect(url).toMatch(/\.woff2$/);
    }
  });

  test("the production build loads nothing from off its own origin", async ({ page }) => {
    test.setTimeout(SLOW_TEST_MS);
    const origin = `http://localhost:${PRODUCTION_PORT}`;
    const requests: string[] = [];
    page.on("request", (r) => requests.push(r.url()));
    await page.goto(`${origin}/`);
    await expect(page.getByTestId("title-name")).toHaveText("Oche", SLOW_PAGE);
    await expect.poll(async () => (await fontFaces(page)).sort(), SLOW_PAGE).toEqual(ON_THE_PAGE);
    expect(requests.filter((url) => url.endsWith(".woff2"))).toHaveLength(UI_FONTS.length);
    expect(requests.filter((url) => !url.startsWith(`${origin}/`))).toEqual([]);
  });

  for (const { what, broken } of [
    { what: "fails to load", broken: "abort" },
    { what: "never answers", broken: "hang" },
  ] as const) {
    test(`the production build starts without a font that ${what}`, async ({
      page,
      pageErrors,
    }) => {
      test.setTimeout(SLOW_TEST_MS);
      let asked = 0;
      await page.route(/bevan.*\.woff2$/, async (route) => {
        asked++;
        if (broken === "abort") await route.abort();
        // Left alone, the request stays open for as long as the page does.
      });
      await page.goto(`http://localhost:${PRODUCTION_PORT}/`, { waitUntil: "domcontentloaded" });
      await expect(page.getByTestId("title-name")).toHaveText("Oche", SLOW_PAGE);
      await expect(page.locator("#app canvas")).toBeVisible(SLOW_PAGE);
      expect(asked).toBeGreaterThan(0);
      expect(await fontFaces(page)).not.toContain("Oche Sign 400 loaded");
      await expect(page.getByTestId("startup-error")).toHaveCount(0, SLOW_PAGE);
      // The browser reports the failed request on the console, and nothing else is wrong.
      if (broken === "abort") {
        for (const error of pageErrors) expect(error).toContain("Failed to load resource");
        pageErrors.length = 0;
      }
    });
  }

  // Each control's focus ring against what was there before it, in the pixels on screen: on the
  // cream of the shop's beer mats, round a fixture card, and on the wood of the big cards.
  for (const { scenario, buttons } of [
    { scenario: "run-shop", buttons: ["shop-buy-3", "shop-buy-4", "shop-continue"] },
    { scenario: "run-choice", buttons: ["card-riskier", "card-safer"] },
    { scenario: "menu-title", buttons: ["continue-run", "new-run"] },
    { scenario: "style-choice", buttons: ["style-old-pair", "style-all-weathers", "style-back"] },
  ]) {
    test(`the focus ring stands out at 3:1 in ${scenario}`, async ({ page }) => {
      // Each button takes two screenshots, which are slow on a software GPU like CI's.
      test.setTimeout(60_000);
      await page.goto(scenarioUrl(scenario, "1"));
      await waitForReady(page);
      for (const id of buttons) {
        const button = page.getByTestId(id);
        const box = await button.boundingBox();
        if (box === null) throw new Error(`${id} isn't on screen`);
        // A pixel wholly in the ring, which runs from 1.5 to 4 px off the middle of the left edge.
        // (A fixture card has no gap: its ring runs from 0 to 3 px.)
        const at = { x: Math.floor(box.x) - 3, y: Math.round(box.y + box.height / 2) };
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        const before = await pixel(page, at);
        // A key press makes the focus a keyboard's, so `:focus-visible` holds.
        await page.keyboard.press("Shift");
        await button.focus();
        await expect(button).toBeFocused();
        const after = await pixel(page, at);
        expect(contrast(before, after), `${id}: ${before} to ${after}`).toBeGreaterThanOrEqual(3);
      }
    });
  }

  test("the visit and its widest checkout route stay inside the slate", async ({ page }) => {
    await page.goto(scenarioUrl("leg-spare-flight", "1"));
    await waitForReady(page);
    const route = page.getByTestId("checkout-hint");
    await expect(route).toHaveText("OUTT20T20Bull");
    await expect(page.getByTestId("visit-slots").locator("> *")).toHaveCount(3);
    expect(await overflowing(page, "visit")).toEqual([]);
    // Three darts on, the last one scored, so the Spare Flight adds a fourth.
    await advance(page, 2400);
    await expect(page.getByTestId("visit-slots").locator("> *")).toHaveText([
      "BULL",
      "T20",
      "20",
      "10",
    ]);
    expect(await overflowing(page, "visit")).toEqual([]);
  });

  // Every label in the widest visits clears the edges of its slot, with the total beside them.
  for (const { width, height, room } of [
    { width: 1280, height: 720, room: 4 },
    { width: 1024, height: 768, room: 4 },
    // The HUD is drawn smaller in these two, and so is the room.
    { width: 800, height: 600, room: 3 },
    { width: 600, height: 900, room: 3 },
  ]) {
    test(`the visit's widest labels have room in their slots at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("leg-wide-labels", "1"));
      await waitForReady(page);
      await advance(page, 2600);
      const slots = page.getByTestId("visit-slots").locator("> *");
      await expect(slots).toHaveText(["MISS", "BULL", "BULL", "BULL"]);
      for (const { label, darts, total } of [
        { label: "MISS", darts: 3, total: 0 },
        { label: "BULL", darts: 3, total: 150 },
        { label: "MISS", darts: 4, total: 0 },
        { label: "BULL", darts: 4, total: 200 },
        // Upgrades can raise a visit to any three digits. In the chalk face 444 is the widest.
        { label: "BULL", darts: 3, total: 444 },
      ]) {
        // Time is frozen, so the HUD doesn't draw over what is set here before it is measured.
        const visit = await page.getByTestId("visit-slots").evaluate(
          (box, { label, darts, total }) => {
            const slot = box.firstElementChild;
            const sum = box.nextElementSibling;
            if (slot === null || sum === null) throw new Error("the visit has no slots or total");
            slot.textContent = label;
            box.replaceChildren(...Array.from({ length: darts }, () => slot.cloneNode(true)));
            sum.textContent = String(total);
            const extent = (node: Node): DOMRect => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return range.getBoundingClientRect();
            };
            return {
              // From the inside of the slot's border to its text, on the tighter side.
              rooms: Array.from(box.children, (s) => {
                const edge = s.getBoundingClientRect();
                const border = Number.parseFloat(getComputedStyle(s).borderLeftWidth);
                const text = extent(s);
                return Math.min(text.left - edge.left, edge.right - text.right) - border;
              }),
              fontSize: Number.parseFloat(getComputedStyle(box.children[0] ?? box).fontSize),
              toTotal: extent(sum).left - box.getBoundingClientRect().right,
            };
          },
          { label, darts, total },
        );
        const what = `${label} ×${darts}, ${total}`;
        expect(visit.rooms, what).toHaveLength(darts);
        for (const side of visit.rooms) expect(side, what).toBeGreaterThanOrEqual(room);
        expect(visit.fontSize, what).toBeGreaterThanOrEqual(11);
        expect(visit.toTotal, what).toBeGreaterThanOrEqual(3);
        expect(await overflowing(page, "visit"), what).toEqual([]);
      }
    });
  }

  for (const reduced of [false, true]) {
    test(`an opponent card shows a ring for the focus, and a dark frame under the pointer${
      reduced ? ", with reduced motion too" : ""
    }`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      await page.goto(scenarioUrl("run-choice", "1"));
      await waitForReady(page);
      const card = page.getByTestId("card-safer");
      const look = (): Promise<{ ring: boolean; darkFrame: boolean; lift: number }> =>
        card.evaluate((c) => {
          const { boxShadow, transform } = getComputedStyle(c);
          return {
            // The ring is the shadow with no blur, spread 3u wide in the colour of `--kit-focus`.
            ring: boxShadow.includes("rgb(232, 174, 71) 0px 0px 0px 3px"),
            // The printed frame ends 6.5u inside the card's edge, here in `--kit-card-ink`.
            darkFrame: boxShadow.includes("rgb(43, 29, 18) 0px 0px 0px 6.5px inset"),
            lift: Math.round(new DOMMatrix(transform === "none" ? "" : transform).m42),
          };
        });
      expect(await look()).toEqual({ ring: false, darkFrame: false, lift: 0 });
      await card.hover();
      await expect.poll(look).toEqual({ ring: false, darkFrame: true, lift: reduced ? 0 : -4 });
      await page.mouse.move(0, 0);
      // A key press makes the focus a keyboard's, so `:focus-visible` holds.
      await page.keyboard.press("Shift");
      await card.focus();
      await expect.poll(look).toEqual({ ring: true, darkFrame: false, lift: 0 });
    });
  }

  test("the 180's banner fits a portrait window", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 900 });
    await page.goto(scenarioUrl("leg-maximum", "1"));
    await waitForReady(page);
    await advance(page, 2000);
    const banner = page.getByTestId("callout-text");
    await expect(banner).toBeVisible();
    const box = await banner.boundingBox();
    if (box === null) throw new Error("the callout isn't on screen");
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(600);
  });

  // The largest writing has room beside the plate alone, so not in a squarer window than these.
  for (const [width, height, sizes] of [
    [800, 600, ["normal", "large"]],
    [1024, 768, ["normal", "large"]],
    [1000, 900, ["normal", "large"]],
    [1280, 1024, ["normal", "large"]],
    [1400, 1000, ["normal", "large"]],
    [1440, 1000, ["normal", "large"]],
    [1500, 1000, ["normal", "large"]],
    [1280, 800, TEXT_SIZES],
    [1280, 720, TEXT_SIZES],
  ] as const) {
    test(`the league plate stays clear of the opponent cards at ${width}×${height}, whoever is on them`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("run-choice", "1"));
      await waitForReady(page);
      // With every habit and strength beside every twist, on both cards, and the longest venue and small talk.
      const over = await page.evaluate(
        ({ sizes, habits, twists, about, venue }) => {
          const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
          const [root] = all("[data-text-size]");
          const [bar] = all('[data-testid="run-bar"]');
          const [place] = all('[data-testid="run-venue"]');
          const [screen] = all(".hud-screen-card");
          const abouts = all(".hud-opponent .hud-opponent-about");
          const lines = [all(".hud-opponent .hud-habit"), all(".hud-opponent-twist-text")];
          if (
            !root ||
            !bar ||
            !place ||
            !screen ||
            [abouts, ...lines].some((l) => l.length !== 2)
          ) {
            throw new Error("the cards aren't on show");
          }
          place.textContent = venue;
          for (const e of abouts) e.textContent = about;
          return sizes.flatMap((size) => {
            root.dataset.textSize = size;
            return habits.flatMap((habit) =>
              twists.flatMap((twist) => {
                for (const e of lines[0] ?? []) e.textContent = habit;
                for (const e of lines[1] ?? []) e.textContent = twist;
                const card = screen.getBoundingClientRect();
                const plate = bar.getBoundingClientRect();
                if (plate.top < 0 || card.bottom > innerHeight)
                  return [`${size}: out of the window`];
                const px = Math.min(plate.bottom - card.top, card.right - plate.left);
                return px > 0 ? [`${size}, ${px} px: ${habit} ${twist}`] : [];
              }),
            );
          });
        },
        {
          sizes: [...sizes],
          habits: (["habit", "strength"] as const)
            .flatMap((kind) => GAME_CONTENT.ofKind(kind))
            .map((def) => `Habit: ${def.name}. ${quirkDescription(def)}`),
          twists: GAME_CONTENT.ofKind("twist").map((def) => def.description),
          about: longest([...CAST.values()].map((c) => c.about)),
          venue: longest(PLACEHOLDER_LADDER.venues.map((v) => v.name)),
        },
      );
      expect(over).toEqual([]);
    });
  }

  test("the league plate keeps its shape while the game is paused, and is narrower beside the cards", async ({
    page,
  }) => {
    test.setTimeout(60_000);
    const plate = page.getByTestId("run-bar");
    await page.goto(scenarioUrl("run-start", "1"));
    await waitForReady(page);
    const playing = await plate.boundingBox();
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeVisible({ timeout: 30_000 });
    expect(await plate.boundingBox()).toEqual(playing);

    await page.goto(scenarioUrl("run-choice", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("run-night")).toBeHidden();
    const beside = await plate.boundingBox();
    expect(beside?.height).toBe(playing?.height);
    expect(beside?.width).toBeLessThan(playing?.width ?? 0);
  });

  for (const reduced of [false, true]) {
    test(`a button ${reduced ? "keeps still with reduced motion" : "eases up on hover"}`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      await page.goto(scenarioUrl("menu-title", "1"));
      await waitForReady(page);
      expect(await page.getByTestId("hud").getAttribute("data-reduced-motion")).toBe(
        String(reduced),
      );
      const button = page.getByTestId("new-run");
      await button.hover();
      const motion = (): Promise<{ durations: string[]; lift: number }> =>
        button.evaluate((b) => {
          const style = getComputedStyle(b);
          return {
            durations: style.transitionDuration.split(", "),
            lift: new DOMMatrix(style.transform === "none" ? "" : style.transform).m42,
          };
        });
      if (reduced) {
        const still = await motion();
        expect(new Set(still.durations)).toEqual(new Set(["0s"]));
        expect(still.lift).toBe(0);
      } else {
        await expect.poll(async () => (await motion()).lift).toBeLessThan(-1);
        expect((await motion()).durations).not.toContain("0s");
      }
    });
  }
});
