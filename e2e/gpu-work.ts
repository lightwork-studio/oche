import type { Page } from "@playwright/test";

/** What a page has asked of the GPU. */
export interface GpuWork {
  /** Shaders linked, textures and buffers made. */
  readonly made: number;
  /** Shader programs linked, of `made`. */
  readonly programs: number;
  /** Textures made, of `made`, and images loaded into one. */
  readonly textures: number;
  readonly draws: number;
  readonly triangles: number;
}

/** Counts what the page asks of the GPU, over every pass, from its next load on. */
export async function countGpuWork(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const work = { made: 0, programs: 0, textures: 0, draws: 0, triangles: 0 };
    Object.assign(window, { gpuWork: work });
    const { prototype } = WebGL2RenderingContext;
    for (const name of ["linkProgram", "texStorage2D", "createBuffer"] as const) {
      const make = prototype[name] as (...args: unknown[]) => unknown;
      Object.assign(prototype, {
        [name](this: WebGL2RenderingContext, ...args: unknown[]) {
          work.made++;
          if (name === "linkProgram") work.programs++;
          if (name === "texStorage2D") work.textures++;
          return make.apply(this, args);
        },
      });
    }
    for (const name of ["texImage2D", "texSubImage2D"] as const) {
      const load = prototype[name] as (...args: unknown[]) => unknown;
      Object.assign(prototype, {
        [name](this: WebGL2RenderingContext, ...args: unknown[]) {
          work.textures++;
          return load.apply(this, args);
        },
      });
    }
    const onlyCounts = () => (window as unknown as { onlyCounts?: boolean }).onlyCounts === true;
    const { clear } = prototype;
    prototype.clear = function (this: WebGL2RenderingContext, mask) {
      if (!onlyCounts()) clear.call(this, mask);
    };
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
          if (!onlyCounts()) draw.apply(this, args);
        },
      });
    };
    watch("drawArrays", (a) => [a[2], 1]);
    watch("drawElements", (a) => [a[1], 1]);
    watch("drawArraysInstanced", (a) => [a[2], a[3]]);
    watch("drawElementsInstanced", (a) => [a[1], a[4]]);
  });
}

/**
 * From now on the page's draw calls are counted but draw nothing (`on`), or draw again. The game does
 * all of its own work either way. A software GPU spends most of a frame on the pixels, so this makes
 * many frames cheap to count. The canvas keeps its last picture.
 */
export async function onlyCount(page: Page, on: boolean): Promise<void> {
  await page.evaluate((on) => void Object.assign(window, { onlyCounts: on }), on);
}

/**
 * From the page's next load on, its draw calls draw nothing. For the tests that look only at the HUD, at
 * what the game says or at where things are: the game does all of its own work, and the software GPU's
 * share, which is most of what a load and a new window size cost, falls away.
 *
 * The browser doesn't paint the page either. While Playwright keeps a trace, a page doesn't wait for its
 * painting, so a test with many window sizes left up to 48 s of it to the software GPU, and the next page to
 * link a shader waited for all of that. Everything still has its place, and counts as visible.
 */
export async function drawNothing(page: Page): Promise<void> {
  await countGpuWork(page);
  await page.addInitScript(() => {
    Object.assign(window, { onlyCounts: true });
    const unpainted = new CSSStyleSheet();
    unpainted.replaceSync(":root { opacity: 0 !important; }");
    document.adoptedStyleSheets = [unpainted];
  });
}

/** Moves on by `ms`, and says what the page has made on the GPU by then and what the frame drew. */
export async function gpuWork(page: Page, ms: number): Promise<GpuWork> {
  return page.evaluate(async (ms) => {
    const total = (window as unknown as { gpuWork: GpuWork }).gpuWork;
    const settled = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await settled();
    const before = { ...total };
    window.__oche?.advance(ms);
    await settled();
    return {
      made: total.made,
      programs: total.programs,
      textures: total.textures,
      draws: total.draws - before.draws,
      triangles: total.triangles - before.triangles,
    };
  }, ms);
}
