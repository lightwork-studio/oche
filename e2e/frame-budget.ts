import type { Page } from "@playwright/test";
import type { GpuWork } from "./gpu-work";
import { expect } from "./support";

/**
 * The most one frame of any scenario may ask of the GPU, over all its passes (the shadows too). A
 * scene that needs more gets cheaper. The budget doesn't grow.
 */
export const FRAME_BUDGET = Object.freeze({ draws: 300, triangles: 500_000 });

export type FrameWork = Pick<GpuWork, "draws" | "triangles">;

/** Fails when `frame` asks more of the GPU than a frame may. */
export function expectInBudget(frame: FrameWork, what: string): void {
  expect(frame.draws, `draw calls of ${what}`).toBeLessThanOrEqual(FRAME_BUDGET.draws);
  expect(frame.triangles, `triangles of ${what}`).toBeLessThanOrEqual(FRAME_BUDGET.triangles);
}

/**
 * What the frame costs that the page shows now. It draws the frame again, as after a change of the
 * window's size: a frame that would show the same picture is left out otherwise.
 */
export async function frameWork(page: Page): Promise<FrameWork> {
  return page.evaluate(async () => {
    const total = (window as unknown as { gpuWork: FrameWork }).gpuWork;
    const settled = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await settled();
    const before = { ...total };
    window.dispatchEvent(new Event("resize"));
    await settled();
    return { draws: total.draws - before.draws, triangles: total.triangles - before.triangles };
  });
}

/** The scenarios without a 3D scene. Every other one has to draw something. */
const NO_SCENE: readonly string[] = [
  "cast-gallery",
  "career-new",
  "career-office",
  "career-pub",
  "career-last-night",
  "career-break",
  "career-broke",
  "career-opens",
  "career-asks",
  "career-card",
  "career-calendar",
  "career-rankings",
  "career-draw",
  "career-draw-names",
  "career-match",
  "career-result",
  "career-week-over",
  "career-player",
  "career-history",
  "career-training",
  "career-money",
  "career-tournament",
  "career-practice",
  "career-faces",
  "career-faces-ageing",
  "career-owing",
];

/** Fails when `frame`, one of `scenario`, is over the budget, or when nothing was drawn at all. */
export function expectScenarioInBudget(frame: FrameWork, scenario: string): void {
  expectInBudget(frame, scenario);
  if (NO_SCENE.includes(scenario)) return;
  expect(frame.draws, `draw calls of ${scenario}, which has a scene`).toBeGreaterThan(0);
}

/** The time between two frames that `mostWork` looks at, in milliseconds. */
const LOOK_EVERY_MS = 100;

/**
 * Moves on by `ms` and gives the most that a frame on the way asks of the GPU, looking every
 * `LOOK_EVERY_MS`. So it also sees what is on screen for a moment only.
 */
export function mostWork(page: Page, ms: number): Promise<FrameWork> {
  return page.evaluate(
    async ({ ms, every }) => {
      const total = (window as unknown as { gpuWork: FrameWork }).gpuWork;
      const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
      const most = { draws: 0, triangles: 0 };
      await nextFrame();
      for (let left = ms; left > 0; left -= every) {
        const before = { ...total };
        window.__oche?.advance(Math.min(left, every));
        await nextFrame();
        most.draws = Math.max(most.draws, total.draws - before.draws);
        most.triangles = Math.max(most.triangles, total.triangles - before.triangles);
      }
      return most;
    },
    { ms, every: LOOK_EVERY_MS },
  );
}
