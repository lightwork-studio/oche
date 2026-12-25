import { test as base, type Page, expect as playwrightExpect } from "@playwright/test";
import { TEXT_SIZES } from "../src/platform/settings";
import type { TestInput, TestState } from "../src/testing/hook";

/**
 * Checks on the page wait up to 30 s, or until the test's own limit. The HUD shows a new state with the next
 * frame, and CI's software GPU can hold one up for longer than Playwright's own 5 s. A check still passes as
 * soon as it is met.
 */
export const expect = playwrightExpect.configure({ timeout: 30_000 });

/** The URL of `scenario` with `seed` in the test build. */
export function scenarioUrl(scenario: string, seed: string): string {
  const params = new URLSearchParams({ scenario, seed });
  return `/?${params}`;
}

/** Waits until the hook says the first frame is on screen, and fails if the page couldn't start. */
export async function waitForReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const hook = window.__oche;
    return hook !== undefined && (hook.isReady() || hook.error() !== null);
  });
  expect(await page.evaluate(() => window.__oche?.error() ?? null)).toBeNull();
}

export async function readState(page: Page): Promise<TestState> {
  return page.evaluate(() => {
    if (!window.__oche) {
      throw new Error("no test hook on this page");
    }
    return window.__oche.state();
  });
}

export async function sendInput(page: Page, input: TestInput): Promise<void> {
  await page.evaluate((i) => window.__oche?.input(i), input);
}

export async function advance(page: Page, ms: number): Promise<void> {
  await page.evaluate((t) => window.__oche?.advance(t), ms);
}

/**
 * Starts the run New run has asked a style for: past the moment in which the screen takes no pick, and
 * then with a click on `style`, which has to be open.
 */
export async function pickStyle(page: Page, style = "house-darts"): Promise<void> {
  const card = page.getByTestId(`style-${style}`);
  await advance(page, 20);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await advance(page, 310);
  await card.click();
}

/** Waits until the page has drawn the state it is in. */
export async function drawFrame(page: Page): Promise<void> {
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

/**
 * Gives the window another size, and waits until the game has taken its shape. The page has its new
 * size first and hears of it later (`resize`), and until then the game answers for the old one.
 */
export async function resizeTo(
  page: Page,
  size: { readonly width: number; readonly height: number },
): Promise<void> {
  await page.setViewportSize(size);
  // The size the game gave its picture, in the same step as its camera and its hand.
  const picture = (): Promise<{ width: number; height: number }> =>
    page.evaluate(() => {
      const canvas = document.querySelector("canvas");
      if (canvas === null) throw new Error("no canvas on the page");
      const { width, height } = canvas.style;
      return { width: Number.parseFloat(width), height: Number.parseFloat(height) };
    });
  await expect.poll(picture, { timeout: 30_000 }).toEqual({ ...size });
}

/** Turns the open settings to one of their pages. */
export async function settingsPage(
  page: Page,
  to: "sound" | "picture" | "game" | "controls",
): Promise<void> {
  await page.getByTestId(`settings-tab-${to}`).click();
  await expect(page.getByTestId(`settings-page-${to}`)).toBeVisible();
}

/**
 * What the hand's footprint reaches into of the notes beside the board, in every size of the writing: a
 * hazard's, a habit's, a twist's and what was just earned. With `hazards`, the hazards' notes say those of them
 * that are the tallest in each size.
 */
export async function coveredNotes(
  page: Page,
  hazards: readonly { readonly name: string; readonly description: string }[] = [],
): Promise<string[]> {
  const about = hazards.map(({ name, description }) => ({ name, description }));
  return page.evaluate(
    ({ sizes, about }) => {
      const root = document.querySelector<HTMLElement>("[data-text-size]");
      if (root === null) throw new Error("no HUD on the page");
      const points = window.__oche?.handFootprint() ?? [];
      if (points.length < 100) throw new Error("the hand doesn't show");
      const notes = [...root.querySelectorAll<HTMLElement>(".hud-hazard-about")];
      const write = (note: HTMLElement | undefined, says: (typeof about)[number]): number => {
        const [name, description] = note?.children ?? [];
        if (note === undefined || !name || !description) throw new Error("no hazard's note");
        name.textContent = says.name;
        description.textContent = says.description;
        return note.getBoundingClientRect().height;
      };
      const set = root.dataset.textSize;
      const covered = sizes.flatMap((size) => {
        root.dataset.textSize = size;
        const tallest = about
          .map((says) => ({ says, height: write(notes[0], says) }))
          .sort((a, b) => b.height - a.height)
          .slice(0, notes.length);
        for (const [i, { says }] of tallest.entries()) write(notes[i], says);
        return [...root.querySelectorAll<HTMLElement>(".hud-right .hud-panel, .hud-tip")]
          .filter((e) => {
            const box = e.getBoundingClientRect();
            return (
              box.width > 0 &&
              points.some(({ x, y }) => {
                const [left, top] = [x * window.innerWidth, y * window.innerHeight];
                return left >= box.left && left <= box.right && top >= box.top && top <= box.bottom;
              })
            );
          })
          .map((e) => `${size}: ${e.dataset.testid}`);
      });
      root.dataset.textSize = set;
      return covered;
    },
    { sizes: TEXT_SIZES, about },
  );
}

/** Those of the HUD's `parts` that the hand's footprint reaches into, by test ID. */
export async function coveredHud(
  page: Page,
  parts: readonly string[],
): Promise<{ points: number; covered: string[] }> {
  return page.evaluate((parts) => {
    const points = window.__oche?.handFootprint() ?? [];
    const covered = parts.filter((id) => {
      const element = document.querySelector(`[data-testid="${id}"]`);
      if (element === null) throw new Error(`no ${id} on the page`);
      // The text itself, for a line that is as wide as the window.
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = (id === "controls-hint" ? range : element).getBoundingClientRect();
      if (box.width === 0) throw new Error(`${id} isn't on screen`);
      return points.some((p) => {
        const x = p.x * window.innerWidth;
        const y = p.y * window.innerHeight;
        return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
      });
    });
    return { points: points.length, covered };
  }, parts);
}

/** Takes a screenshot with nothing left to chance: CSS animations stopped and no caret. */
export async function stableScreenshot(page: Page, path?: string): Promise<Buffer> {
  return page.screenshot({
    animations: "disabled",
    caret: "hide",
    scale: "css",
    ...(path === undefined ? {} : { path }),
  });
}

/**
 * Counts the distinct colours on a coarse grid over a PNG, decoded by the browser. A blank or
 * failed canvas gives one colour.
 */
export async function countColours(page: Page, png: Buffer): Promise<number> {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("no 2D context");
    }
    ctx.drawImage(image, 0, 0);
    const colours = new Set<string>();
    for (let y = 0; y < image.height; y += 16) {
      for (let x = 0; x < image.width; x += 16) {
        colours.add(ctx.getImageData(x, y, 1, 1).data.join(","));
      }
    }
    return colours.size;
  }, png.toString("base64"));
}

/**
 * How two PNGs of the same size differ, for the message of a test that wants them the same: how many
 * pixels, by how much at most (of 255, in one colour), and the box they lie in. Decoded by the browser.
 */
export async function pixelDifference(page: Page, a: Buffer, b: Buffer): Promise<string> {
  return page.evaluate(
    async (pngs) => {
      const [one, two] = await Promise.all(
        pngs.map(async (base64) => {
          const image = new Image();
          image.src = `data:image/png;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("no 2D context");
          ctx.drawImage(image, 0, 0);
          return ctx.getImageData(0, 0, image.width, image.height);
        }),
      );
      if (one === undefined || two === undefined) throw new Error("two pictures are needed");
      const { width, height } = one;
      if (width !== two.width || height !== two.height) {
        return `one is ${width}×${height} and the other ${two.width}×${two.height}`;
      }
      let [count, most] = [0, 0];
      let [left, top, right, bottom] = [width, height, -1, -1];
      for (let i = 0; i < width * height; i++) {
        let by = 0;
        for (let c = 4 * i; c < 4 * i + 4; c++) {
          by = Math.max(by, Math.abs((one.data[c] ?? 0) - (two.data[c] ?? 0)));
        }
        if (by === 0) continue;
        const [x, y] = [i % width, Math.floor(i / width)];
        count++;
        most = Math.max(most, by);
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      if (count === 0) return "no pixel differs, only the files";
      return `${count} pixels differ, by ${most} of 255 at most, from (${left}, ${top}) to (${right}, ${bottom})`;
    },
    [a.toString("base64"), b.toString("base64")],
  );
}

/**
 * Records uncaught errors and console errors from `page` in `errors`. The `test` below does this
 * for its own page. Call it for every extra page a test opens, with the `pageErrors` fixture.
 */
export function collectPageErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.push(message.text());
    }
  });
}

/**
 * Playwright's `test`, plus a check on every test that the page logged no errors. A test that
 * expects an error reads and empties `pageErrors`.
 */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      collectPageErrors(page, errors);
      await use(errors);
      expect(errors, "errors logged by the page").toEqual([]);
    },
    { auto: true },
  ],
});
