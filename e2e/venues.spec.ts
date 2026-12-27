import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import { readBoard } from "./board-pixels";
import {
  advance,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

/**
 * The four venues, each with moments of its signature hazard to look at, in milliseconds: at its
 * calmest or its first frame, and on from there to its thickest, widest or deepest: at 2.9 s both
 * follow spots cross one number, and at 14 s the frost is all the way in. The player's visit timer
 * runs out at 15 s, and the opponent's darts would then cover the board, so the smoke at its
 * thickest has a test of its own.
 */
const VENUES = [
  { id: "back-room", moments: [0, 2000, 6000, 10_000] },
  { id: "harbour-bar", moments: [0, 1500, 4600, 7700] },
  { id: "ski-lodge", moments: [0, 5000, 10_000, 14_000] },
  { id: "league-final", moments: [0, 2900, 6000, 10_000] },
] as const;

/** The tour's halls, which have no hazard: at their first frame, and after a while. */
const HALLS = [
  "sports-hall",
  "stage-tour",
  "stage-thursday",
  "stage-seaside",
  "stage-world",
] as const;
/** The board with everything round it: the surround, the mats and the ornament's inner half. */
const ROUND_THE_BOARD = { centre: { x: 640, y: 360 }, radius: 255 };

/**
 * The three moments of the smoke's loop (`SMOKE_LOOP_MS`) when a number is hardest to read. The
 * last is the worst. Found by reading the board every half second of the whole loop.
 */
const THICKEST_SMOKE_MS = [16_500, 107_500, 157_500];

/**
 * The least the board changes, on average per colour channel, while a hazard moves over it. The
 * least of the four, the Harbour Bar, reaches 2.7. With the hazards frozen the Ski Lodge's fire
 * still wavers, which changes the board by 0.06, and the other rooms leave it as it is.
 */
const HAZARD_MOVES = 1;

/** When the League Final's first camera flash is at its brightest. */
const FIRST_FLASH_MS = 435;

/** A circle on the page, in pixels, with only the board in it: the board's edge is just outside. */
const BOARD = { centre: { x: 640, y: 360 }, radius: 158 };

/** Hides everything over the 3D scene: the HUD and the reticle. */
async function hideOverlays(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `#app > :not(canvas[data-engine]), #app > :not(canvas[data-engine]) * {
      visibility: hidden !important;
    }`,
  });
}

/**
 * The mean difference between two screenshots of the page within `radius` pixels of `centre`, per
 * colour channel, from 0 to 255.
 */
async function difference(
  page: Page,
  a: Buffer,
  b: Buffer,
  { centre, radius }: { readonly centre: Vec2; readonly radius: number },
): Promise<number> {
  return page.evaluate(
    async ({ shots, centre, radius }) => {
      const read = async (base64: string): Promise<ImageData> => {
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
      };
      const [one, two] = await Promise.all(shots.map(read));
      if (!one || !two || one.data.length !== two.data.length) {
        throw new Error("the shots differ in size");
      }
      let sum = 0;
      let count = 0;
      for (let y = 0; y < one.height; y++) {
        for (let x = 0; x < one.width; x++) {
          if (Math.hypot(x + 0.5 - centre.x, y + 0.5 - centre.y) > radius) continue;
          for (let channel = 0; channel < 3; channel++) {
            const i = (y * one.width + x) * 4 + channel;
            sum += Math.abs((one.data[i] ?? 0) - (two.data[i] ?? 0));
            count++;
          }
        }
      }
      return sum / count;
    },
    { shots: [a.toString("base64"), b.toString("base64")], centre, radius },
  );
}

/** The mean colour of a screenshot. */
async function meanColour(page: Page, png: Buffer): Promise<{ red: number; blue: number }> {
  return page.evaluate(async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2D context");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, 1, 1);
    const [red = 0, , blue = 0] = ctx.getImageData(0, 0, 1, 1).data;
    return { red, blue };
  }, png.toString("base64"));
}

/** Opens `venue` and takes a shot at each moment, after `look` had its look at the page. */
async function watch(
  page: Page,
  venue: { readonly id: string; readonly moments: readonly number[] },
  look: (atMs: number) => Promise<void> = async () => {},
): Promise<Buffer[]> {
  await page.goto(scenarioUrl(`venue-${venue.id}`, "1"));
  await waitForReady(page);
  expect((await readState(page)).venue).toBe(venue.id);
  await hideOverlays(page);
  const shots: Buffer[] = [];
  let now = 0;
  for (const moment of venue.moments) {
    await advance(page, moment - now);
    now = moment;
    shots.push(await page.screenshot());
    await look(moment);
  }
  return shots;
}

/**
 * The most the board itself changes from the first shot to a later one. Only the board counts, not
 * the room round it, where other things move too, such as the League Final's bulbs.
 */
async function motion(page: Page, shots: readonly Buffer[]): Promise<number> {
  const [first, ...later] = shots;
  if (first === undefined) throw new Error("no shots");
  let most = 0;
  for (const shot of later) most = Math.max(most, await difference(page, first, shot, BOARD));
  return most;
}

/** Fails unless every ring and number of the board reads, `when` the message says. */
async function expectReadable(page: Page, when: string): Promise<void> {
  const { treble, double, numbers } = await readBoard(page);
  for (const ring of [...treble, ...double]) {
    expect(ring.contrast, `the ring at ${ring.deg}° ${when}`).toBeGreaterThan(60);
    expect(ring.width, `the ring's width at ${ring.deg}° ${when}`).toBeGreaterThan(4);
    expect(ring.width, `the ring's width at ${ring.deg}° ${when}`).toBeLessThan(11);
  }
  for (const number of numbers) {
    expect(number.contrast, `the number at ${number.deg}° ${when}`).toBeGreaterThanOrEqual(3);
  }
}

interface GpuWork {
  readonly shaders: number;
  readonly textures: number;
}

/** Counts the shader programs the page links and the textures it loads, from its first moment. */
async function countGpuWork(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const work = { shaders: 0, textures: 0 };
    Object.assign(window, { gpuWork: work });
    const { prototype } = WebGL2RenderingContext;
    const { linkProgram, texStorage2D } = prototype;
    prototype.linkProgram = function (program) {
      work.shaders++;
      linkProgram.call(this, program);
    };
    prototype.texStorage2D = function (...args) {
      work.textures++;
      texStorage2D.apply(this, args);
    };
  });
}

async function gpuWork(page: Page): Promise<GpuWork> {
  return page.evaluate(() => ({ ...(window as unknown as { gpuWork: GpuWork }).gpuWork }));
}

/** What the page has asked of the GPU once the next room is ready: its textures load one a frame. */
async function roomReady(page: Page): Promise<GpuWork> {
  let ready = await gpuWork(page);
  for (let i = 0; i < 40; i++) {
    await advance(page, 20);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    const now = await gpuWork(page);

    if (now.textures === ready.textures) break;
    ready = now;
  }
  return ready;
}

/**
 * Expects that the way into a room that was `ready` held no frame up: nothing was left to compile, and
 * nothing to load but the new lamp's shadow map.
 */
async function expectNoWork(page: Page, ready: GpuWork, way: string): Promise<void> {
  const { shaders, textures } = await gpuWork(page);
  expect(shaders, `shaders compiled on the way ${way}`).toBe(ready.shaders);
  expect(textures, `textures loaded on the way ${way}`).toBeLessThanOrEqual(ready.textures + 1);
}

test.describe("venues", () => {
  for (const venue of VENUES) {
    test(`${venue.id}: the board reads through its hazard, which moves and calms down with reduced motion`, async ({
      page,
    }) => {
      // Two page loads and a dozen screenshots, on a software GPU that draws about a frame a second.
      test.setTimeout(150_000);
      const shots = await watch(page, venue, (atMs) => expectReadable(page, `after ${atMs} ms`));
      const full = await motion(page, shots);
      expect(full, "the hazard moves over the board").toBeGreaterThan(HAZARD_MOVES);

      await page.emulateMedia({ reducedMotion: "reduce" });
      const calm = await motion(page, await watch(page, venue));
      expect(calm, "it calms down with reduced motion").toBeLessThan(full * 0.65);
    });
  }

  for (const id of HALLS) {
    test(`${id}: the board reads, and nothing moves on it or round it`, async ({ page }) => {
      test.setTimeout(90_000);
      const [first, later] = await watch(page, { id, moments: [0, 3000] }, (atMs) =>
        expectReadable(page, `after ${atMs} ms`),
      );
      if (first === undefined || later === undefined) throw new Error("no shots");
      expect(await difference(page, first, later, ROUND_THE_BOARD)).toBeLessThan(0.05);
    });
  }

  test("back-room: the board reads through the smoke at its thickest", async ({ page }) => {
    // Three screenshots of a room full of smoke, on a software GPU.
    test.setTimeout(90_000);
    // A bare board in the Back Room: no leg is on, so no darts cover it by then.
    await page.goto(scenarioUrl("board-default", "1"));
    await waitForReady(page);
    expect((await readState(page)).venue).toBe("back-room");
    let now = 0;
    for (const moment of THICKEST_SMOKE_MS) {
      await advance(page, moment - now);
      now = moment;
      await expectReadable(page, `after ${moment} ms`);
    }
  });

  test("league-final: a camera flashes beside the board, but not with reduced motion", async ({
    page,
  }) => {
    // Two page loads.
    test.setTimeout(90_000);
    const spot = { centre: { x: 285, y: 588 }, radius: 12 };
    const flash = async (): Promise<number> => {
      await page.goto(scenarioUrl("venue-league-final", "1"));
      await waitForReady(page);
      await hideOverlays(page);
      const before = await page.screenshot();
      await advance(page, FIRST_FLASH_MS);
      return difference(page, before, await page.screenshot(), spot);
    };
    expect(await flash()).toBeGreaterThan(60);
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await flash()).toBeLessThan(5);
  });

  test("no venue changes where a dart lands", async ({ page }) => {
    // Four page loads.
    test.setTimeout(150_000);
    const aims: readonly Vec2[] = [
      { x: 0, y: 103 },
      { x: -103, y: -20 },
      { x: 300, y: -200 },
    ];
    const landings: { x: number; y: number; score: number }[][] = [];
    for (const { id } of VENUES) {
      await page.goto(scenarioUrl(`venue-${id}`, "landing"));
      await waitForReady(page);
      for (const aim of aims) {
        const at = await page.evaluate((p) => window.__oche?.boardToViewport(p), aim);
        if (at === undefined) throw new Error("no test hook on this page");
        await sendInput(page, { type: "pointer-move", ...at });
        await advance(page, 400);
        await sendInput(page, { type: "pointer-down", ...at });
        await sendInput(page, { type: "pointer-up", ...at });
        await advance(page, 400);
      }
      const { game } = await readState(page);
      const darts = game?.darts ?? [];
      expect(darts).toHaveLength(3);
      landings.push(darts.map(({ x, y, score }) => ({ x, y, score })));
    }
    for (const landing of landings) expect(landing).toEqual(landings[0]);
  });

  test("a run plays each leg in its venue's room, and moves when the venue changes", async ({
    page,
  }) => {
    // The new room can take the software GPU a while to draw for the first time.
    test.setTimeout(120_000);
    await countGpuWork(page);
    // The bare wall below the board, clear of the HUD: teal boards at the Harbour Bar, red brick in
    // the Back Room. The dark behind a screen doesn't change which colour leads.
    const wall = { x: 300, y: 600, width: 60, height: 20 };

    // A run lost at the Harbour Bar, on its summary.
    await page.goto(scenarioUrl("run-summary", "1"));
    await waitForReady(page);
    expect(await readState(page)).toMatchObject({
      venue: "harbour-bar",
      run: { screen: "summary", venue: "harbour-bar" },
    });
    const before = await meanColour(page, await page.screenshot({ clip: wall }));
    expect(before.blue).toBeGreaterThan(before.red * 1.5);

    // The next run starts in the Back Room, which gets ready behind the summary.
    const ready = await roomReady(page);
    // Longer than the summary holds a press off for.
    await advance(page, 400);
    await page.getByTestId("summary-new-run").click();
    await pickStyle(page);
    await advance(page, 100);
    await expect
      .poll(async () => (await readState(page)).venue, { timeout: 30_000 })
      .toBe("back-room");
    expect((await readState(page)).run).toMatchObject({ leg: 0, screen: null, venue: "back-room" });
    await expect(page.getByTestId("run-venue")).toHaveText("The Back Room", { timeout: 30_000 });
    const after = await meanColour(page, await page.screenshot({ clip: wall }));
    expect(after.red).toBeGreaterThan(after.blue * 1.5);
    await expectNoWork(page, ready, "in");
  });

  test("the daily run's room is ready behind the title, and the title's behind its pause", async ({
    page,
  }) => {
    // Three moves to another room, each of which can take the software GPU a while to draw for the first time.
    test.setTimeout(180_000);
    await countGpuWork(page);
    const venue = () => expect.poll(async () => (await readState(page)).venue, { timeout: 30_000 });
    // The other run waits at the Harbour Bar, and a daily run starts in the Back Room.
    await page.goto(scenarioUrl("daily-title", "1"));
    await waitForReady(page);
    await venue().toBe("harbour-bar");
    let ready = await roomReady(page);
    await page.getByTestId("daily-run").click();
    await advance(page, 20);
    await venue().toBe("back-room");
    await expect(page.getByTestId("run-night")).toHaveText("Daily run", { timeout: 30_000 });
    await expectNoWork(page, ready, "to the daily run");

    await advance(page, 600);
    const before = await gpuWork(page);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("quit-to-menu")).toBeVisible();
    ready = await roomReady(page);
    expect(ready.textures).toBeGreaterThan(before.textures);
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await venue().toBe("harbour-bar");
    await expect(page.getByTestId("daily-run")).toBeVisible({ timeout: 30_000 });
    await expectNoWork(page, ready, "back to the title");

    // A new run of the other kind starts in the daily run's room, but its board may be of another size: the
    // room is built for that one behind the styles.
    await advance(page, 400);
    await roomReady(page);
    await page.getByTestId("new-run").click();
    await advance(page, 400);
    await page.getByTestId("confirm-new-run").click();
    await advance(page, 400);
    ready = await roomReady(page);
    await page.getByTestId("style-house-darts").click();
    await advance(page, 20);
    await venue().toBe("back-room");
    await expect(page.getByTestId("run-night")).not.toHaveText("Daily run", { timeout: 30_000 });
    await expectNoWork(page, ready, "to a new run");
  });
});
