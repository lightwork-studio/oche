import type { CDPSession, Page } from "@playwright/test";
import {
  advanceAndCount,
  expectInBudget,
  FRAME_BUDGET,
  type FrameWork,
  frameWork,
} from "./frame-budget";
import { countGpuWork, gpuWork } from "./gpu-work";
import { expect, scenarioUrl, test, waitForReady } from "./support";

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
  const before = await advanceAndCount(page, 0);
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
  await open(page, "run-paused");
  const whole = await frameWork(page);
  expect(whole.draws, "another size, or the same one again").toBeGreaterThan(0);
  expect((await gpuWork(page, 500)).draws, "half a second of pause").toBe(0);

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
  expect((await gpuWork(page, 0)).draws, "nothing more to draw").toBe(0);

  await page.getByTestId("resume").click();
  expect((await gpuWork(page, 100)).draws, "play goes on").toBeGreaterThan(0);
});

/** What a page still holds on to once its garbage is gone. */
interface Kept {
  /** The game's data, in kB: every object, array, string and number, but no code. */
  readonly data: number;
  readonly nodes: number;
  readonly listeners: number;
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
}

/**
 * How much more may be there after the tenth run than after the second. By then the game has made
 * everything it keeps, so nothing may be added. Only the data gets some room: the browser's own
 * records of the page grow by about 50 kB in those eight runs. The state of the game at one moment is
 * about 25 kB, so a game that kept that much of every run would be over.
 */
const MAY_GROW: Kept = {
  data: 150,
  nodes: 0,
  listeners: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
};

/** What grew by more than it may, by name. */
function grown(before: Kept, after: Kept): string[] {
  return (Object.keys(MAY_GROW) as (keyof Kept)[]).filter(
    (name) => after[name] - before[name] > MAY_GROW[name],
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
    nodes: metric("Nodes"),
    listeners: metric("JSEventListeners"),
    geometries: gpu.geometries,
    textures: gpu.textures,
    programs: gpu.programs,
  };
}

interface Played {
  /** The frames that drew something, and the most that one of them asked of the GPU. */
  readonly frames: number;
  readonly most: FrameWork;
  /** The venues, screens and results it went through. */
  readonly seen: string[];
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
    const most = { draws: 0, triangles: 0 };
    const behind: string[] = [];
    const shown = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
    let frames = 0;
    for (;;) {
      const state = hook.state();
      if (state.run === null || state.game === null) throw new Error("no run to play");
      if (state.run.number >= run) {
        return { frames, most, seen: [...seen].sort(), behind };
      }
      const at = state.run.screen ?? (state.game.phase === "leg-over" ? "result" : "leg");
      seen.add(at === "leg" ? `leg at ${state.venue}` : at);
      const before = { ...total };
      // A leg is long and its frames are alike, but every screen gets a frame or two.
      hook.advance(at === "leg" ? 4000 : 700);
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
  // Few pixels: a software GPU spends nearly all of a frame on them, and nothing here counts them.
  test.use({ viewport: { width: 160, height: 90 } });

  test("ten runs keep to the frame budget and leave nothing behind in memory", async ({ page }) => {
    test.setTimeout(420_000);
    await open(page, "benchmark");
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");

    const first = await playToRun(page, 3);
    const afterTwo = await kept(page, cdp);
    const rest = await playToRun(page, 11);
    const afterTen = await kept(page, cdp);
    // Into the first leg of run 11.
    await page.evaluate(() => window.__oche?.advance(3000));
    const times = await timeFrames(page, 60);

    const most = {
      draws: Math.max(first.most.draws, rest.most.draws),
      triangles: Math.max(first.most.triangles, rest.most.triangles),
    };
    // Frame times are for reading only. They depend on the machine, and here there is no GPU.
    console.log(
      [
        `Benchmark: 10 runs, ${first.frames + rest.frames} frames`,
        `  most draw calls in a frame: ${most.draws} of ${FRAME_BUDGET.draws}`,
        `  most triangles in a frame: ${Math.round(most.triangles)} of ${FRAME_BUDGET.triangles}`,
        `  the game's work on a frame: ${middle(times.work)}`,
        `  a frame at 160 × 90 on the software GPU: ${middle(times.whole)}`,
        `  kept after run 2: ${JSON.stringify(afterTwo)}`,
        `  kept after run 10: ${JSON.stringify(afterTen)}`,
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
      "summary",
      "title",
    ];
    expect(first.seen).toEqual(everywhere);
    expect(rest.seen).toEqual(everywhere);
    expectInBudget(most, "the benchmark's frames");
    // A frame that is left out must not leave the HUD behind.
    expect([...first.behind, ...rest.behind], "where the HUD was behind the game").toEqual([]);
    expect(grown(afterTwo, afterTen), "what grew between the second run and the tenth").toEqual([]);

    // The check has to notice a game that keeps things: here the state after each of eight runs, one
    // element that is no longer on the page, one listener, and one shape on the GPU.
    await page.evaluate(async () => {
      const state = window.__oche?.state();
      const { three } = window as unknown as ThreeWindow;
      const left = document.createElement("div");
      left.addEventListener("click", () => {});
      const leak = Array.from({ length: 8 }, () => structuredClone(state));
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
    expect(grown(afterTwo, leaky)).toEqual(["data", "nodes", "listeners", "geometries"]);
  });
});
