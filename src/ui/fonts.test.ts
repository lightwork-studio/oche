import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FONT_LIMIT_MS, loadUiFonts, UI_FONTS } from "./fonts";

/** A font set where `odd` behaves as told and every other face loads at once. */
function fontSet(odd: string, load: () => Promise<FontFace[]>) {
  return { load: vi.fn((font: string) => (font === odd ? load() : Promise.resolve([]))) };
}

/** Whether `promise` has settled, once everything already due has run. */
async function settled(promise: Promise<unknown>): Promise<boolean> {
  let done = false;
  void promise.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(0);
  return done;
}

const SIGN = '400 16px "Oche Sign"';

describe("loadUiFonts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for every face, and resolves as soon as they are in", async () => {
    const fonts = fontSet(SIGN, () => Promise.resolve([]));
    expect(await settled(loadUiFonts(fonts))).toBe(true);
    expect(fonts.load.mock.calls.map(([font]) => font)).toEqual([...UI_FONTS]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("goes on without a face that fails to load", async () => {
    const fonts = fontSet(SIGN, () => Promise.reject(new Error("no such file")));
    expect(await settled(loadUiFonts(fonts))).toBe(true);
  });

  it("waits for a slow face, but goes on at the limit when one never answers", async () => {
    expect(FONT_LIMIT_MS).toBeLessThanOrEqual(3000);
    const loading = loadUiFonts(fontSet(SIGN, () => new Promise(() => {})));
    await vi.advanceTimersByTimeAsync(FONT_LIMIT_MS - 1);
    expect(await settled(loading)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await settled(loading)).toBe(true);
  });

  it("waits for as long as it takes without a limit, as the frozen test build does", async () => {
    let arrive = (_: FontFace[]): void => {};
    const fonts = fontSet(SIGN, () => new Promise((resolve) => (arrive = resolve)));
    const loading = loadUiFonts(fonts, null);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await settled(loading)).toBe(false);
    arrive([]);
    expect(await settled(loading)).toBe(true);
  });
});
