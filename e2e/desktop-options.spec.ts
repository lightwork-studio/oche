import type { Page } from "@playwright/test";
import type { DisplayState } from "../src/platform/desktop";
import { advance, expect, settingsPage, test, waitForReady } from "./support";

/** The desktop build's options, which `electron/e2e/` tests, have no place in a browser. */
test("a browser shows no display options and no Quit game", async ({ page }) => {
  await page.goto("/");
  await waitForReady(page);
  await expect(page.getByTestId("title-settings")).toBeVisible();
  await expect(page.getByTestId("quit-game")).toHaveCount(0);
  await page.getByTestId("title-settings").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  for (const id of ["fullscreen", "resolution", "vsync", "vsync-note"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
});

/** What the title and the lesson say when the picture has been gone for longer than it takes to come back. */
async function withoutPicture(page: Page): Promise<{ title: string; lesson: string }> {
  await page.goto("/?seed=picture");
  await waitForReady(page);
  await page.evaluate(async () => {
    const canvas = document.querySelector("canvas");
    const card = canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (canvas == null || card == null) throw new Error("no picture to lose");
    const lost = new Promise((r) => canvas.addEventListener("webglcontextlost", r, { once: true }));
    card.loseContext();
    await lost;
    const later = performance.now() + 60_000;
    performance.now = () => later;
  });
  await advance(page, 400);
  const note = page.getByTestId("title-note");
  await expect(note).toBeVisible();
  const title = await note.innerText();
  await page.getByTestId("start-lesson").click();
  await advance(page, 100);
  const held = page.getByTestId("pause-held");
  await expect(held).toBeVisible();
  return { title, lesson: await held.innerText() };
}

test("a browser is told to reload the page when the picture doesn't come back", async ({
  page,
}) => {
  const reload = "The picture is still gone. Reload the page to get it back.";
  expect(await withoutPicture(page)).toEqual({ title: reload, lesson: reload });
});

/** What the desktop build puts on the page, played by the test: every write is counted. */
interface FakeShell {
  /** Whether writes work. */
  works: boolean;
  /** The settings as they were stored, one text for each write. */
  readonly stored: string[];
}

test.describe("with the desktop build's options", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const shell: FakeShell = { works: true, stored: [] };
      const state: DisplayState = {
        mode: "windowed",
        resolution: { width: 1280, height: 720 },
        resolutions: [{ width: 1280, height: 720 }],
        // The choice waits for a restart, which has the longest note.
        vsync: false,
        vsyncNow: true,
        kept: true,
      };
      Object.assign(window, {
        shell,
        ocheDesktop: {
          storage: {
            read: () => null,
            write: (area: string, _name: string, text: string) => {
              if (!shell.works) throw new Error("EPERM");
              if (area === "settings") shell.stored.push(text);
            },
          },
          display: { get: () => state, set: () => state, onChange: () => () => {} },
          quit: () => {},
        },
      });
    });
  });

  test("nobody is told to reload the page when the picture doesn't come back", async ({ page }) => {
    const wait = "The picture is gone for a moment. You can go on once it is back.";
    expect(await withoutPicture(page)).toEqual({ title: wait, lesson: wait });
  });

  for (const [width, height] of [
    [960, 540],
    [1280, 720],
    [1024, 768],
    [800, 600],
  ] as const) {
    test(`the settings fit a ${width} × ${height} window with every option and note`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await waitForReady(page);
      await page.evaluate(() => {
        (window as unknown as { shell: FakeShell }).shell.works = false;
      });
      await page.getByTestId("title-settings").click();
      await page.getByTestId("mute").check();
      await expect(page.getByTestId("settings-not-kept")).toBeVisible();
      await settingsPage(page, "picture");
      await expect(page.getByTestId("vsync-note")).toHaveText(
        "Restart the game to turn VSync off.",
      );
      const panel = page.getByTestId("settings-panel");
      const box = await panel.boundingBox();
      if (box === null) throw new Error("the panel isn't on screen");
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      // Nothing in it sticks out of it, and nothing lies over a control.
      const hidden = await panel.evaluate((el) => {
        const outer = el.getBoundingClientRect();
        return [...el.querySelectorAll<HTMLElement>("*:not(option)")]
          .filter((part) => {
            const r = part.getBoundingClientRect();
            // The other pages.
            if (part.getClientRects().length === 0) return false;
            const inside =
              r.top >= outer.top &&
              r.bottom <= outer.bottom &&
              r.left >= outer.left &&
              r.right <= outer.right;
            const cut = part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0;
            const control = part.matches("input, select");
            const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !inside || (cut && !control) || (control && at !== part);
          })
          .map((part) => part.dataset.testid ?? part.textContent);
      });
      expect(hidden).toEqual([]);
      await page.screenshot({ path: `test-results/shots/desktop-options-${width}.png` });
    });
  }

  test("a volume slider on the move writes once it rests, and keeps its last value on quitting", async ({
    page,
  }) => {
    await page.goto("/");
    await waitForReady(page);
    await page.getByTestId("title-settings").click();
    const stored = () =>
      page.evaluate(() => (window as unknown as { shell: FakeShell }).shell.stored);
    const channels = {
      volume: "volume",
      effects: "volume-effects",
      music: "volume-music",
      crowd: "volume-crowd",
    };
    let writes = 0;
    for (const [key, id] of Object.entries(channels)) {
      // Twenty steps in one go, as a drag sends them.
      await page.getByTestId(id).evaluate((el: HTMLInputElement) => {
        for (let value = 60; value > 40; value--) {
          el.value = String(value);
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      await expect.poll(async () => (await stored()).length, id).toBe(++writes);
      expect(JSON.parse((await stored()).at(-1) ?? ""), id).toMatchObject({ [key]: 41 });
      // One more step, and the page is left in the same moment.
      const last = await page.getByTestId(id).evaluate((el: HTMLInputElement) => {
        const { shell } = window as unknown as { shell: FakeShell };
        el.value = "7";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        const before = shell.stored.length;
        window.dispatchEvent(new Event("pagehide"));
        return { before, after: shell.stored.length, text: shell.stored.at(-1) ?? "" };
      });
      expect(last, id).toMatchObject({ before: writes, after: ++writes });
      expect(JSON.parse(last.text), id).toMatchObject({ [key]: 7 });
    }
  });
});
