/** A canvas stand-in for unit tests, which have no DOM. It takes any drawing call and draws nothing. */
export function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  const ctx: Record<string, unknown> = {
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  };
  const context = new Proxy(ctx, {
    get: (target, key) => target[String(key)] ?? (() => {}),
  });
  return { width, height, getContext: () => context } as unknown as HTMLCanvasElement;
}
