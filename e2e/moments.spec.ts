import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import type { TestState } from "../src/testing/hook";
import {
  advance,
  coveredHud,
  drawFrame,
  expect,
  readState,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

const STEP_MS = 1000 / 60;

/** The middle of some beds, in board millimetres. */
const SINGLE_20 = { x: 0, y: 134 };
const TREBLE_20 = { x: 0, y: 103 };
const DOUBLE_10 = { x: 157.9, y: -51.3 };

type Playing = TestState & {
  game: NonNullable<TestState["game"]>;
  moments: NonNullable<TestState["moments"]>;
};

async function readPlay(page: Page): Promise<Playing> {
  const state = await readState(page);
  if (state.game === null || state.moments === null) throw new Error("the page shows no game");
  return state as Playing;
}

async function open(page: Page, scenario: string): Promise<void> {
  await page.goto(scenarioUrl(scenario, "1"));
  await waitForReady(page);
}

/** Where a board point is on the page at rest, from 0 to 1. The hook answers for the resting view. */
async function onPage(page: Page, point: Vec2): Promise<Vec2> {
  return page.evaluate((p) => {
    if (!window.__oche) throw new Error("no test hook on this page");
    return window.__oche.boardToViewport(p);
  }, point);
}

async function click(page: Page, at: Vec2): Promise<void> {
  await sendInput(page, { type: "pointer-move", ...at });
  await sendInput(page, { type: "pointer-down", ...at });
  await sendInput(page, { type: "pointer-up", ...at });
  await advance(page, STEP_MS);
}

/** Steps until `done`, and fails if it never is. */
async function stepUntil(page: Page, done: (state: Playing) => boolean): Promise<Playing> {
  for (let i = 0; i < 120; i++) {
    const state = await readPlay(page);
    if (done(state)) return state;
    await advance(page, STEP_MS);
  }
  throw new Error("it never happened");
}

/** The red, green and blue of the page at each point, given from 0 to 1. */
async function colours(page: Page, points: readonly Vec2[]): Promise<number[][]> {
  const png = await page.screenshot();
  return page.evaluate(
    async ({ base64, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no 2D context");
      ctx.drawImage(image, 0, 0);
      return points.map(({ x, y }) => [
        ...ctx.getImageData(Math.round(x * image.width), Math.round(y * image.height), 1, 1).data,
      ]);
    },
    { base64: png.toString("base64"), points },
  );
}

const isRed = ([r = 0, g = 0, b = 0]: readonly number[] = []): boolean =>
  r > 1.6 * g && r > 1.6 * b;

interface GpuWork {
  /** Shaders linked, textures and buffers made. */
  readonly made: number;
  readonly draws: number;
  readonly triangles: number;
}

/** Counts what the page asks of the GPU, over every pass, from its next load on. */
async function countGpuWork(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const work = { made: 0, draws: 0, triangles: 0 };
    Object.assign(window, { gpuWork: work });
    const { prototype } = WebGL2RenderingContext;
    for (const name of ["linkProgram", "texStorage2D", "createBuffer"] as const) {
      const make = prototype[name] as (...args: unknown[]) => unknown;
      Object.assign(prototype, {
        [name](this: WebGL2RenderingContext, ...args: unknown[]) {
          work.made++;
          return make.apply(this, args);
        },
      });
    }
    /** `counts` finds the corners and the instances of a draw among its arguments. */
    const watch = (
      name: "drawArrays" | "drawElements" | "drawArraysInstanced" | "drawElementsInstanced",
      counts: (args: number[]) => [number | undefined, number | undefined],
    ): void => {
      const draw = prototype[name] as (...args: number[]) => void;
      Object.assign(prototype, {
        [name](this: WebGL2RenderingContext, ...args: number[]) {
          const [corners = 0, instances = 1] = counts(args);
          work.draws++;
          work.triangles += (corners / 3) * instances;
          draw.apply(this, args);
        },
      });
    };
    watch("drawArrays", (a) => [a[2], 1]);
    watch("drawElements", (a) => [a[1], 1]);
    watch("drawArraysInstanced", (a) => [a[2], a[3]]);
    watch("drawElementsInstanced", (a) => [a[1], a[4]]);
  });
}

/** Moves on by `ms`, and says what the page has made on the GPU by then and what the frame drew. */
async function gpuWork(page: Page, ms: number): Promise<GpuWork> {
  return page.evaluate(async (ms) => {
    const total = (window as unknown as { gpuWork: GpuWork }).gpuWork;
    const settled = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await settled();
    const before = { ...total };
    window.__oche?.advance(ms);
    await settled();
    return {
      made: total.made,
      draws: total.draws - before.draws,
      triangles: total.triangles - before.triangles,
    };
  }, ms);
}

test.describe("big moments", () => {
  test("a 180 punches the camera in and has the crowd cheer with the sound, then all is calm", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, "leg-maximum");
    await advance(page, 1700);
    const landed = await stepUntil(page, (s) => s.sounds.some((x) => x.name === "maximum"));
    expect(landed.sounds.filter((s) => s.name === "crowd").map((s) => s.reaction)).toEqual([
      landed.moments.crowd.reaction,
    ]);
    expect(landed.moments).toMatchObject({ crowd: { reaction: "cheer" }, fanfares: ["maximum"] });
    await advance(page, 200);
    const { moments, game } = await readPlay(page);
    expect(moments.camera?.kind).toBe("punch");
    expect(moments.camera?.by).toBeGreaterThan(1.25);
    expect(moments.camera?.about.x).toBeCloseTo(game.darts[2]?.x ?? Number.NaN, 3);
    // Home before the player can throw again, and long over later.
    const next = await stepUntil(page, (s) => s.game.phase !== "visit-over");
    expect(next.moments.camera).toBeNull();
    await advance(page, 3000);
    expect((await readPlay(page)).moments).toMatchObject({
      camera: null,
      crowd: { reaction: null },
      fanfares: [],
    });
  });

  test("with reduced motion no camera moves and nothing flies, though the crowd still reacts", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, "leg-maximum");
    // The double 20 on the right of the darts, which a punch-in would move away.
    const mark = [await onPage(page, { x: 20, y: 165 })];
    expect(isRed((await colours(page, mark))[0])).toBe(true);
    await advance(page, 1700);
    await stepUntil(page, (s) => s.sounds.some((x) => x.name === "maximum"));
    await advance(page, 200);
    expect((await readPlay(page)).moments).toMatchObject({
      camera: null,
      crowd: { reaction: "cheer" },
    });
    await drawFrame(page);
    expect(isRed((await colours(page, mark))[0])).toBe(true);
  });

  test("a dart thrown while the camera pushes in goes where it goes without the move", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const landings: unknown[] = [];
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await open(page, "moment-free");
      await advance(page, 300);
      await click(page, await onPage(page, SINGLE_20));
      await stepUntil(page, (s) => s.game.phase === "aiming");
      expect((await readPlay(page)).game.scores[0]).toBe(20);
      // Where the treble 20 is on the page once the picture is enlarged about the double 10.
      const [rest, about] = [await onPage(page, TREBLE_20), await onPage(page, DOUBLE_10)];
      const pointer = await onPage(page, { x: 150, y: -50 });
      await sendInput(page, { type: "pointer-move", ...pointer });
      await advance(page, 2500);
      const during = await readPlay(page);
      const by = during.moments.camera?.by ?? 1;
      if (reducedMotion === "reduce") expect(during.moments.camera).toBeNull();
      else expect(during.moments.camera?.kind).toBe("push");
      // The picture moves with the camera.
      await drawFrame(page);
      const moved = {
        x: about.x + (rest.x - about.x) * by,
        y: about.y + (rest.y - about.y) * by,
      };
      const [there, here] = await colours(page, [moved, rest]);
      expect(isRed(there), "the treble 20 where the camera shows it").toBe(true);
      expect(isRed(here), "the treble 20 where it rests").toBe(reducedMotion === "reduce");
      // The pointer still aims at the point of the board it aims at without the move, and the
      // reticle there is where the dart lands.
      const under = await page.evaluate((p) => window.__oche?.viewportToBoard(p), pointer);
      expect(under?.x).toBeCloseTo(150, 6);
      expect(under?.y).toBeCloseTo(-50, 6);
      expect(during.game.aim.x).toBeCloseTo(150, 6);
      const { reticle } = during.game;
      await click(page, pointer);
      const thrown = await stepUntil(page, (s) => s.game.phase !== "flight");
      const dart = thrown.game.darts[1];
      expect(dart?.x).toBeCloseTo(reticle.x, 6);
      expect(dart?.y).toBeCloseTo(reticle.y, 6);
      landings.push(dart);
    }
    expect(landings[0]).toEqual(landings[1]);
  });

  test("a won run gets a second cheer and the biggest fanfare, behind its result card", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, "moment-run-won");
    await advance(page, 1200);
    const checkout = await stepUntil(page, (s) => s.moments.crowd.reaction === "cheer");
    expect(checkout.moments.fanfares).toEqual(["checkout"]);
    expect(checkout.run?.status).toBe("playing");
    await advance(page, 1200);
    const won = await stepUntil(page, (s) => s.run?.status === "won");
    expect(won.moments).toMatchObject({
      camera: null,
      crowd: { reaction: "cheer" },
      fanfares: ["checkout", "run"],
    });
    expect(won.sounds.filter((s) => s.name === "crowd").map((s) => s.reaction)).toEqual([
      "cheer",
      "cheer",
    ]);
  });

  test("clicking on through a punch-in sends the camera home at once", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, "moment-free");
    await advance(page, 300);
    await click(page, await onPage(page, { x: 0, y: 166 }));
    const punched = await stepUntil(page, (s) => s.moments.camera?.kind === "punch");
    await advance(page, 200);
    expect((await readPlay(page)).moments.camera?.by).toBeGreaterThan(1.35);
    await click(page, { x: 0.5, y: 0.5 });
    await advance(page, 150);
    const { moments, clock } = await readPlay(page);
    expect(moments.camera).toBeNull();
    expect(moments.crowd.reaction).toBe("cheer");
    // Without the click it would still be all the way in.
    expect(clock.timeMs - punched.clock.timeMs).toBeLessThan(500);
  });

  test("the hand keeps clear of the HUD while the camera pushes in, in any window", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await open(page, "moment-free");
    await advance(page, 300);
    await click(page, await onPage(page, SINGLE_20));
    await advance(page, 6000);
    expect((await readPlay(page)).moments.camera?.by).toBeCloseTo(1.09, 3);
    for (const [width, height] of [
      [1280, 720],
      [1024, 768],
      [800, 600],
      [600, 900],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => window.innerWidth), { timeout: 30_000 })
        .toBe(width);
      await drawFrame(page);
      const { points, covered } = await coveredHud(page, [
        "scoreboard",
        "visit",
        "economy",
        "rival",
        "turn",
        "controls-hint",
        "settings-button",
      ]);
      expect(points, `the hand shows at ${width}x${height}`).toBeGreaterThan(100);
      expect(covered, `what the hand covers at ${width}x${height}`).toEqual([]);
    }
  });

  for (const scenario of [
    "crowd-back-room",
    "crowd-harbour-bar",
    "crowd-ski-lodge",
    "crowd-league-final",
    // The same in a room the leg has moved to.
    "moment-moved",
  ]) {
    test(`${scenario}: a moment makes nothing new on the GPU and stays in budget`, async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await countGpuWork(page);
      await open(page, scenario);
      await advance(page, 400);
      // The first frame in a room can take a software GPU a while.
      await expect
        .poll(async () => (await readState(page)).venue, { timeout: 30_000 })
        .toBe(scenario === "moment-moved" ? "league-final" : scenario.replace("crowd-", ""));
      await drawFrame(page);
      // The hand has thrown before the 180, and its darts have been drawn.
      const before = await gpuWork(page, 1200);
      let most = before;
      for (const ms of [200, 200, 300, 600]) {
        const now = await gpuWork(page, ms);
        most = {
          made: now.made,
          draws: Math.max(most.draws, now.draws),
          triangles: Math.max(most.triangles, now.triangles),
        };
      }
      expect((await readPlay(page)).moments.fanfares).toEqual(["maximum"]);
      expect(most.made, "shaders, textures and buffers made in the moment").toBe(before.made);
      expect(most.draws).toBeGreaterThan(20);
      expect(most.draws).toBeLessThan(150);
      expect(most.triangles).toBeLessThan(200_000);
    });
  }
});
