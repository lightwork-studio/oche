import { describe, expect, it } from "vitest";
import { hasWebGl2, showStartupError, webGlAdvice } from "./startup-error";

interface Fake {
  readonly attributes: Record<string, string>;
  readonly dataset: Record<string, string>;
  readonly style: { cssText: string };
  readonly children: Fake[];
  textContent: string;
  setAttribute(name: string, value: string): void;
  append(...children: Fake[]): void;
}

function fake(): Fake {
  const attributes: Record<string, string> = {};
  const children: Fake[] = [];
  return {
    attributes,
    children,
    dataset: {},
    style: { cssText: "" },
    textContent: "",
    setAttribute: (name, value) => {
      attributes[name] = value;
    },
    append: (...more) => children.push(...more),
  };
}

/** What the page says after `showStartupError`, line by line. */
function shown(message: string, advice?: string): readonly string[] {
  let box: Fake | undefined;
  const root = {
    replaceChildren: (child: Fake) => {
      box = child;
    },
  };
  const doc = { createElement: fake } as unknown as Document;
  showStartupError(root as unknown as HTMLElement, message, advice ?? null, doc);
  expect(box).toMatchObject({
    attributes: { role: "alert" },
    dataset: { testid: "startup-error" },
  });
  return box?.children.map((child) => child.textContent) ?? [];
}

describe("showStartupError", () => {
  it("replaces the page with the reason the game couldn't start", () => {
    expect(shown("The model is damaged.")).toEqual([
      "Oche couldn't start.",
      "The model is damaged.",
    ]);
  });

  it("says first what the player can do without WebGL, in a browser and in the desktop game", () => {
    const error = "THREE.WebGLRenderer: Error creating WebGL context.";
    expect(shown(error, webGlAdvice(false))).toEqual([
      "Oche couldn't start.",
      "Oche needs WebGL 2. Switch on hardware acceleration in your browser, or try another one.",
      error,
    ]);
    // There is no browser to switch it on in.
    expect(webGlAdvice(true)).toBe(
      "Oche needs WebGL 2. Update your graphics card's driver, then start the game again.",
    );
  });

  it("knows whether there is WebGL 2", () => {
    const doc = (gl: object | null): Document =>
      ({ createElement: () => ({ getContext: () => gl }) }) as unknown as Document;
    expect(hasWebGl2(doc({}))).toBe(true);
    expect(hasWebGl2(doc(null))).toBe(false);
  });
});
