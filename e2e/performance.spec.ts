import type { CDPSession, Page } from "@playwright/test";
import { STYLES } from "../src/core/content/styles";
import { TIERS } from "../src/core/content/tiers";
import { expectInBudget, FRAME_BUDGET, type FrameWork, frameWork } from "./frame-budget";
import { countGpuWork, gpuWork, onlyCount } from "./gpu-work";
import {
  advance,
  expect,
  pickStyle,
  scenarioUrl,
  settingsPage,
  stableScreenshot,
  test,
  waitForReady,
} from "./support";

// What the game costs: how much its frames draw, that a frame with nothing new isn't drawn, and that
// run after run leaves nothing behind in memory. e2e/scenarios.spec.ts holds every scenario to the
// same budget of draw calls and triangles.

// A trace keeps copies of the page inside the page, and those would count as the game's memory.
test.use({ trace: "off" });

/** The parts of Three.js these tests use. The page has the real ones. */
interface Mesh {
  readonly isMesh?: boolean;
  readonly children: Mesh[];
  readonly geometry: { readonly index: { count: number } | null; clone(): Mesh["geometry"] };
  frustumCulled: boolean;
  visible: boolean;
  clone(recursive: boolean): Mesh & { geometry: Mesh["geometry"] };
  add(child: Mesh): void;
  remove(child: Mesh): void;
  traverse(visit: (child: Mesh) => void): void;
}
interface Renderer {
  readonly isWebGLRenderer?: boolean;
  readonly info: { memory: { geometries: number; textures: number }; programs: unknown[] | null };
  forceContextLoss(): void;
  forceContextRestore(): void;
}
interface Three {
  renderer: Renderer | null;
  /** The scene on the game's canvas: the one with the most in it. */
  stage(): Mesh;
}
type ThreeWindow = Window & { three: Three };

/** Finds the page's Three.js renderer and scenes, the way its browser devtools do. */
async function findThree(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Weak, so this list doesn't keep a scene the game is done with.
    const scenes: WeakRef<Mesh>[] = [];
    const size = (scene: Mesh): number => {
      let count = 0;
      scene.traverse(() => count++);
      return count;
    };
    const three: Three = {
      renderer: null,
      stage() {
        const biggest = scenes
          .flatMap((scene) => scene.deref() ?? [])
          .sort((a, b) => size(b) - size(a))[0];
        if (biggest === undefined) throw new Error("no scene on the page");
        return biggest;
      },
    };
    const devtools = new EventTarget();
    devtools.addEventListener("observe", (event) => {
      const { detail } = event as CustomEvent<Renderer & Mesh>;
      if (detail.isWebGLRenderer) three.renderer = detail;
      else scenes.push(new WeakRef(detail));
    });
    Object.assign(window, { three, __THREE_DEVTOOLS__: devtools });
  });
}

async function open(page: Page, scenario: string): Promise<void> {
  await countGpuWork(page);
  await findThree(page);
  await page.goto(scenarioUrl(scenario, "1"));
  await waitForReady(page);
}

test("a scene over the budget fails the check, in draw calls and in triangles", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page, "board-default");
  const before = await frameWork(page);
  expect(before.draws).toBeGreaterThan(0);
  expectInBudget(before, "the scene as it is");

  /** Hangs copies of the scene's smallest or largest mesh in it, `draws` or `triangles` worth. */
  const crowd = (which: "smallest" | "largest", more: number): Promise<number> =>
    page.evaluate(
      ({ which, more }) => {
        const stage = (window as unknown as ThreeWindow).three.stage();
        const meshes: { mesh: Mesh; triangles: number }[] = [];
        stage.traverse((mesh) => {
          const corners = mesh.isMesh ? (mesh.geometry.index?.count ?? 0) : 0;
          if (corners > 0) meshes.push({ mesh, triangles: corners / 3 });
        });
        meshes.sort((a, b) => a.triangles - b.triangles);
        const model = which === "smallest" ? meshes[0] : meshes.at(-1);
        if (model === undefined) throw new Error("no mesh in the scene");
        const copies = which === "smallest" ? more : Math.ceil(more / model.triangles);
        for (let i = 0; i < copies; i++) {
          const copy = model.mesh.clone(false);
          copy.frustumCulled = false;
          copy.visible = true;
          stage.add(copy);
        }
        return copies;
      },
      { which, more },
    );

  await crowd("smallest", FRAME_BUDGET.draws);
  const manyDraws = await frameWork(page);
  expect(manyDraws.triangles, "only the draw calls are over").toBeLessThan(FRAME_BUDGET.triangles);
  expect(() => expectInBudget(manyDraws, "300 more meshes")).toThrow(/draw calls of 300 more/);

  await page.reload();
  await waitForReady(page);
  await crowd("largest", FRAME_BUDGET.triangles);
  const manyTriangles = await frameWork(page);
  expect(() => expectInBudget({ ...manyTriangles, draws: 0 }, "a finer scene")).toThrow(
    /triangles of a finer scene/,
  );
});

test("draws nothing while nothing changes, and draws again as soon as something does", async ({
  page,
}) => {
  test.setTimeout(90_000);
  // What WebGL has against a call, such as freeing what belongs to a card that is gone.
  const refused: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("INVALID_")) refused.push(message.text());
  });
  await open(page, "run-paused");
  const whole = await frameWork(page);
  expect(whole.draws, "another size, or the same one again").toBeGreaterThan(0);
  expect((await gpuWork(page, 500)).draws, "half a second of pause").toBe(0);
  const before = await stableScreenshot(page);

  // A graphics card that was reset has lost the picture, even if nothing in the game changed.
  await page.evaluate(async () => {
    const { renderer } = (window as unknown as ThreeWindow).three;
    const canvas = document.querySelector("canvas");
    if (renderer === null || canvas === null) throw new Error("no renderer on the page");
    const heard = (name: string) =>
      new Promise((r) => canvas.addEventListener(name, r, { once: true }));
    const lost = heard("webglcontextlost");
    renderer.forceContextLoss();
    await lost;
    // The browser gives a context back only after everyone has heard that it is gone.
    await new Promise((r) => setTimeout(r));
    const restored = heard("webglcontextrestored");
    renderer.forceContextRestore();
    await restored;
  });
  expect((await gpuWork(page, 0)).draws, "after the graphics card came back").toBe(whole.draws);
  expect((await stableScreenshot(page)).equals(before), "the same picture as before").toBe(true);
  expect((await gpuWork(page, 0)).draws, "nothing more to draw").toBe(0);
  expect(refused, "calls WebGL refused").toEqual([]);

  // The slider changes no picture. But some settings do, so all of them draw again.
  await page.getByTestId("pause-settings").click();
  expect((await gpuWork(page, 0)).draws, "the settings over the same picture").toBe(0);
  await page.getByTestId("volume").focus();
  await page.keyboard.press("ArrowLeft");
  expect((await gpuWork(page, 0)).draws, "after a setting changed").toBe(whole.draws);
  // These change the picture itself, and nothing moves in the pause to show them later. The draws are only
  // counted from here on.
  await onlyCount(page, true);
  for (const [what, tab, change] of [
    ["the safe colours", "picture", () => page.getByTestId("safe-colours").click()],
    ["the text size", "picture", () => page.getByTestId("text-size").selectOption("largest")],
    ["reduced motion", "picture", () => page.getByTestId("reduced-motion").click()],
    ["the sway assist", "game", () => page.getByTestId("sway-assist").selectOption("strong")],
  ] as const) {
    await settingsPage(page, tab);
    expect((await gpuWork(page, 0)).draws, `the page with ${what}`).toBe(0);
    await change();
    expect((await gpuWork(page, 0)).draws, what).toBeGreaterThan(0);
  }

  await page.keyboard.press("Escape");
  await page.getByTestId("resume").click();
  expect((await gpuWork(page, 100)).draws, "play goes on").toBeGreaterThan(0);
});

test("the room goes on behind the title, the starting styles and the shop", async ({ page }) => {
  test.setTimeout(90_000);
  for (const scenario of ["menu-title", "style-choice", "run-shop"]) {
    await open(page, scenario);
    expect((await gpuWork(page, 500)).draws, scenario).toBeGreaterThan(0);
  }
});

test("the starting styles follow the choice, and the picture is drawn anew once one is picked", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page, "style-choice");
  await expect(page.getByTestId("style-handful")).toBeFocused({ timeout: 30_000 });
  await advance(page, 400);
  expect((await gpuWork(page, 0)).draws, "time stands still").toBe(0);

  // The cards lie over the picture, so another choice shows without a new one.
  const before = await stableScreenshot(page);
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("style-all-weathers")).toBeFocused();
  expect((await gpuWork(page, 0)).draws, "the same room behind the cards").toBe(0);
  expect((await stableScreenshot(page)).equals(before), "the choice moved on").toBe(false);

  // The run starts at once, before time has moved a step.
  await page.keyboard.press("Enter");
  expect((await gpuWork(page, 0)).draws, "the run's first leg").toBeGreaterThan(0);
  await expect(page.getByTestId("style-choice")).toBeHidden();
  await expect(page.getByTestId("turn-name")).toBeVisible();
});

test("a notice goes away in the pause menu, without a new picture", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, "board-default");
  await page.evaluate(() => localStorage.setItem("oche.save.profile", "{ not a profile"));
  await page.goto("/?seed=notice-e2e");
  await waitForReady(page);
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 400);
  await page.keyboard.press("Escape");
  await advance(page, 20);
  await expect(page.getByTestId("resume")).toBeVisible();
  await expect(page.getByTestId("save-notice")).toBeVisible();
  expect((await gpuWork(page, 20)).draws, "the game stands still").toBe(0);

  await page.getByTestId("save-notice-dismiss").click();
  expect((await gpuWork(page, 20)).draws, "the same picture").toBe(0);
  await expect(page.getByTestId("save-notice")).toBeHidden();
});

/** What a page still holds on to once its garbage is gone. */
interface Kept {
  /** The game's data, in kB: every object, array, string and number, but no code. */
  readonly data: number;
  /**
   * What typed arrays and image data hold, in kB. Their bytes are outside the heap, so they don't
   * count as `data`.
   */
  readonly buffers: number;
  readonly nodes: number;
  readonly listeners: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
}

/**
 * How much more may be there after the tenth run than after the second. The runs repeat the first two
 * (`benchmark.ts`), so by then the game has made everything it keeps, and nothing may be added. Only
 * the data gets some room: about 45 kB of it come in those eight runs without the game keeping
 * anything of its own, for example Three.js's record of each light it has seen. They have 32 legs, so
 * a game that kept 1.5 kB of every leg would be over. The page's nodes sometimes read one higher, so
 * they may grow by less than one a run.
 */
const MAY_GROW: Kept = {
  data: 80,
  buffers: 16,
  nodes: 4,
  listeners: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
};

/** How many runs on seeds of their own follow: one with each of the starting styles. */
const NEW_RUNS = 4;

/**
 * How much more may be there after `NEW_RUNS` runs that the game hasn't seen before. These four, one
 * with each style and all nights among them, add about 340 kB of data. Most of that is what the game
 * worked out about boards new to it: how the opponents rank their beds, kept for the last 24 boards
 * (`board-cache.ts`), and their checkout routes, kept for the last 12 (`CHECKOUT_BOARDS`). So this finds
 * what grows by 65 kB and more with every new run. Less than that, it can't tell from the caches. The page is at another screen than before, so its nodes and
 * listeners differ by a few either way.
 */
const MAY_GROW_WITH_NEW_RUNS: Kept = {
  ...MAY_GROW,
  data: 600,
  buffers: 64,
  nodes: 100,
  listeners: 5,
};

/** What grew by more than it may, by name. */
function grown(before: Kept, after: Kept, mayGrow = MAY_GROW): string[] {
  return (Object.keys(mayGrow) as (keyof Kept)[]).filter(
    (name) => after[name] - before[name] > mayGrow[name],
  );
}

/** The kinds of heap nodes that aren't the game's data: what the browser makes to run its code. */
const NOT_DATA = new Set(["code", "native", "object shape", "hidden", "synthetic"]);

/**
 * The data on the heap, in kB, from a full heap snapshot, which collects the garbage first. The
 * heap's plain size won't do: the browser compiles the code it runs often, a megabyte of it and more
 * over the first ten runs, and when it does that is up to chance.
 */
async function dataKb(cdp: CDPSession): Promise<number> {
  const chunks: string[] = [];
  const add = ({ chunk }: { chunk: string }) => chunks.push(chunk);
  cdp.on("HeapProfiler.addHeapSnapshotChunk", add);
  await cdp.send("HeapProfiler.takeHeapSnapshot", { reportProgress: false });
  cdp.off("HeapProfiler.addHeapSnapshotChunk", add);
  const { snapshot, nodes } = JSON.parse(chunks.join("")) as {
    snapshot: { meta: { node_fields: string[]; node_types: [string[]] } };
    nodes: number[];
  };
  const fields = snapshot.meta.node_fields;
  const [type, size] = [fields.indexOf("type"), fields.indexOf("self_size")];
  let bytes = 0;
  for (let i = 0; i < nodes.length; i += fields.length) {
    const kind = snapshot.meta.node_types[0][nodes[i + type] ?? -1] ?? "";
    if (!NOT_DATA.has(kind)) bytes += nodes[i + size] ?? 0;
  }
  return Math.round(bytes / 1024);
}

async function kept(page: Page, cdp: CDPSession): Promise<Kept> {
  await cdp.send("HeapProfiler.collectGarbage");
  const data = await dataKb(cdp);
  const { backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const metric = (name: string): number => {
    const found = metrics.find((m) => m.name === name);
    if (found === undefined) throw new Error(`the browser has no metric ${name}`);
    return found.value;
  };
  const gpu = await page.evaluate(() => {
    const info = (window as unknown as ThreeWindow).three.renderer?.info;
    if (!info) throw new Error("no renderer on the page");
    return { ...info.memory, programs: info.programs?.length ?? 0 };
  });
  return {
    data,
    buffers: Math.round(backingStorageSize / 1024),
    nodes: metric("Nodes"),
    listeners: metric("JSEventListeners"),
    geometries: gpu.geometries,
    textures: gpu.textures,
    programs: gpu.programs,
  };
}

/** What the page asked its worker to make, all of it sounds, and how much of that is there. */
interface Jobs {
  asked: number;
  done: number;
}

/** Counts the worker's jobs, from the page's next load on. */
async function countJobs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const jobs: Jobs = { asked: 0, done: 0 };
    Object.assign(window, { jobs });
    const { postMessage } = Worker.prototype;
    const heard = new WeakSet<Worker>();
    Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]) {
      jobs.asked++;
      if (!heard.has(this)) this.addEventListener("message", () => jobs.done++);
      heard.add(this);
      Reflect.apply(postMessage, this, args);
    };
  });
}

/**
 * Waits until the page has made all of its sounds, 7 MB and more of them. Its worker starts on them
 * with the page, and on a busy machine it is still at it after two runs.
 */
async function allSoundsMade(page: Page): Promise<void> {
  const jobs = () => page.evaluate(() => (window as unknown as { jobs: Jobs }).jobs);
  await expect.poll(async () => (await jobs()).asked).toBeGreaterThan(0);
  await expect
    .poll(
      async () => {
        const { asked, done } = await jobs();
        return asked - done;
      },
      { timeout: 120_000 },
    )
    .toBe(0);
}

interface Played {
  /** The frames that drew something, and the most that one of them asked of the GPU. */
  readonly frames: number;
  readonly most: FrameWork;
  /** The venues, screens and results it went through. */
  readonly seen: string[];
  /** The styles its runs were played with. */
  readonly styles: string[];
  /** The nights its runs were on. */
  readonly nights: string[];
  /** How many legs they lost and played again on a spare. */
  readonly spared: number;
  /** Where the HUD still showed another turn or score than the game had, one frame later. */
  readonly behind: string[];
}

/** Lets the benchmark play on until it starts its run number `run`. */
function playToRun(page: Page, run: number): Promise<Played> {
  return page.evaluate(async (run) => {
    const hook = window.__oche;
    if (hook === undefined) throw new Error("no test hook on this page");
    const total = (window as unknown as { gpuWork: FrameWork }).gpuWork;
    const seen = new Set<string>();
    const styles = new Set<string>();
    const nights = new Set<string>();
    const spared = new Set<string>();
    const most = { draws: 0, triangles: 0 };
    const behind: string[] = [];
    const shown = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
    let frames = 0;
    for (;;) {
      const state = hook.state();
      if (state.run === null || state.game === null) throw new Error("no run to play");
      if (state.run.number >= run) {
        return {
          frames,
          most,
          seen: [...seen].sort(),
          styles: [...styles].sort(),
          nights: [...nights].sort(),
          spared: spared.size,
          behind,
        };
      }
      const at = state.run.screen ?? (state.game.phase === "leg-over" ? "result" : "leg");
      seen.add(at === "leg" ? `leg at ${state.venue}` : at);
      if (at === "leg") styles.add(state.run.style);
      if (at === "leg") nights.add(state.run.stats.terms.tier);
      const { legsLost } = state.run.stats;
      if (at === "leg" && legsLost > 0) spared.add(`${state.run.number}: ${legsLost}`);
      const before = { ...total };
      // A leg is long and its frames are alike, but the test player looks at each screen for little
      // more than a second, and every one gets a few frames. They leave the shop 600 ms after they
      // bought something, and a step is shorter than that, so every run draws the shop as it was left.
      // The page keeps the shop it drew last, and would otherwise keep another one after the same run.
      // One step a display frame: a second step in the same one is drawn in the next, and the two
      // would count as one frame.
      hook.advance(at === "leg" ? 1000 : 400);
      await new Promise((r) => requestAnimationFrame(r));
      const { hud, run: now } = hook.state();
      const turn = document.querySelector('[data-testid="turn"]')?.getAttribute("data-you");
      if (
        (hud?.turn && turn !== String(hud.turn.you)) ||
        hud?.players.some((player, i) => shown(`score-${i}`) !== String(player.score))
      ) {
        behind.push(`run ${now?.number}, leg ${now?.leg}`);
      }
      const draws = total.draws - before.draws;
      if (draws > 0) frames++;
      most.draws = Math.max(most.draws, draws);
      most.triangles = Math.max(most.triangles, total.triangles - before.triangles);
    }
  }, run);
}

/** Lets the benchmark play on until the player aims in the first leg. */
function playToLeg(page: Page): Promise<void> {
  return page.evaluate(async () => {
    const hook = window.__oche;
    if (hook === undefined) throw new Error("no test hook on this page");
    while (hook.state().run?.screen !== null) {
      hook.advance(200);
      await new Promise((r) => requestAnimationFrame(r));
    }
  });
}

/** Plays `frames` frames of one step each, like the real clock on a 60 Hz display, and times them. */
function timeFrames(page: Page, frames: number): Promise<{ work: number[]; whole: number[] }> {
  return page.evaluate(async (frames) => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    if (!gl) throw new Error("no canvas on the page");
    const work: number[] = [];
    const whole: number[] = [];
    const pixel = new Uint8Array(4);
    for (let i = 0; i < frames; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const start = performance.now();
      window.__oche?.advance(1000 / 60 + 0.001);
      work.push(performance.now() - start);
      // Reading a pixel waits until the frame is drawn.
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      whole.push(performance.now() - start);
    }
    return { work, whole };
  }, frames);
}

const middle = (times: readonly number[]): string => {
  const sorted = [...times].sort((a, b) => a - b);
  const at = (part: number) => (sorted[Math.floor((sorted.length - 1) * part)] ?? 0).toFixed(1);
  return `${at(0.5)} ms (95% within ${at(0.95)} ms)`;
};

test.describe("the benchmark", () => {
  // Few pixels: a software GPU spends nearly all of a frame on them.
  test.use({ viewport: { width: 160, height: 90 } });

  test("runs keep to the frame budget and leave nothing behind in memory", async ({ page }) => {
    test.setTimeout(420_000);
    await countJobs(page);
    await open(page, "benchmark");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");

    // Into the first leg, for the frame times. These frames are really drawn.
    await playToLeg(page);
    const times = await timeFrames(page, 30);
    // From here on the draw calls are only counted. The game doesn't know.
    await onlyCount(page, true);

    const first = await playToRun(page, 3);
    await allSoundsMade(page);
    const afterTwo = await kept(page, cdp);
    const rest = await playToRun(page, 11);
    const afterTen = await kept(page, cdp);
    const news = await playToRun(page, 11 + NEW_RUNS);
    const afterNew = await kept(page, cdp);

    const stretches = [first, rest, news];
    const most = {
      draws: Math.max(...stretches.map((s) => s.most.draws)),
      triangles: Math.max(...stretches.map((s) => s.most.triangles)),
    };
    const frames = stretches.reduce((sum, s) => sum + s.frames, 0);
    // Frame times are for reading only. They depend on the machine, and here there is no GPU.
    console.log(
      [
        `Benchmark: ${10 + NEW_RUNS} runs, ${frames} frames`,
        `  legs played again on a spare: ${stretches.map((s) => s.spared).join(", ")}`,
        `  most draw calls in a frame: ${most.draws} of ${FRAME_BUDGET.draws}`,
        `  most triangles in a frame: ${Math.round(most.triangles)} of ${FRAME_BUDGET.triangles}`,
        `  the game's work on a frame: ${middle(times.work)}`,
        `  a frame at 160 × 90 on the software GPU: ${middle(times.whole)}`,
        `  kept after run 2: ${JSON.stringify(afterTwo)}`,
        `  kept after run 10: ${JSON.stringify(afterTen)}`,
        `  kept after ${NEW_RUNS} new runs: ${JSON.stringify(afterNew)}`,
      ].join("\n"),
    );

    // The runs went everywhere, so nothing above was left out.
    const everywhere = [
      "book",
      "boss",
      "choice",
      "leg at back-room",
      "leg at harbour-bar",
      "leg at league-final",
      "leg at ski-lodge",
      "result",
      "shop",
      "style",
      "summary",
      "title",
    ];
    for (const { seen } of stretches) expect(seen).toEqual(everywhere);
    // The new runs are played with every style there is, for what each adds to a frame and to memory.
    expect(news.styles).toEqual(STYLES.map(({ id }) => id).sort());
    // And on every night. Where a night has spare legs, the player loses a leg and plays it again.
    expect(news.nights).toEqual(TIERS.map(({ id }) => id).sort());
    for (const { spared } of stretches) expect(spared).toBeGreaterThan(0);
    expectInBudget(most, "the benchmark's frames");
    // A frame that is left out must not leave the HUD behind.
    expect(
      stretches.flatMap((s) => s.behind),
      "where the HUD was behind the game",
    ).toEqual([]);
    expect(grown(afterTwo, afterTen), "what grew between the second run and the tenth").toEqual([]);
    expect(
      grown(afterTen, afterNew, MAY_GROW_WITH_NEW_RUNS),
      `what grew over ${NEW_RUNS} new runs`,
    ).toEqual([]);

    // The checks have to notice a game that keeps things. This keeps what eight runs would leave if
    // each of their 32 legs kept where its darts landed and a small typed array, and each run an
    // element that is no longer on the page, and one listener and one shape on the GPU. The data is
    // about 150 kB, well over the limit, so another version of the browser doesn't tip it.
    await page.evaluate(async () => {
      const { three } = window as unknown as ThreeWindow;
      const left = Array.from({ length: 8 }, () => document.createElement("div"));
      left[0]?.addEventListener("click", () => {});
      const leak = Array.from({ length: 32 }, () => ({
        darts: Array.from({ length: 96 }, (_, n) => ({ x: n / 7, y: n / 11 })),
        picture: new Uint8Array(1024),
      }));
      Object.assign(window, { leak, left });
      const stage = three.stage();
      let model: Mesh | null = null;
      stage.traverse((mesh) => {
        if (mesh.isMesh) model ??= mesh;
      });
      const copy = (model as Mesh | null)?.clone(false);
      if (!copy) throw new Error("no mesh in the scene");
      copy.geometry = copy.geometry.clone();
      copy.frustumCulled = false;
      copy.visible = true;
      stage.add(copy);
      window.dispatchEvent(new Event("resize"));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      stage.remove(copy);
    });
    const leaky = await kept(page, cdp);
    console.log(`  kept after a leak on purpose: ${JSON.stringify(leaky)}`);
    expect(grown(afterNew, leaky)).toEqual(["data", "buffers", "nodes", "listeners", "geometries"]);
  });
});
