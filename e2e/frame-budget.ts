import type { Page } from "@playwright/test";
import { type GpuWork, gpuWork } from "./gpu-work";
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

/** Moves on by `ms`, and says what the frame costs that the page then shows. */
export async function advanceAndCount(page: Page, ms: number): Promise<FrameWork> {
  const frame = await gpuWork(page, ms);
  return frame.draws > 0 ? frame : frameWork(page);
}
