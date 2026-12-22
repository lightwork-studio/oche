import { describe, expect, it } from "vitest";
import { showStartupError } from "./startup-error";

describe("showStartupError", () => {
  it("replaces the page with the reason the game couldn't start", () => {
    const created: { tag: string; attributes: Record<string, string> }[] = [];
    const doc = {
      createElement(tag: string) {
        const element = {
          tag,
          attributes: {} as Record<string, string>,
          dataset: {} as Record<string, string>,
          style: { cssText: "" },
          textContent: "",
          setAttribute(name: string, value: string) {
            element.attributes[name] = value;
          },
        };
        created.push(element);
        return element;
      },
    };
    let shown: unknown[] = [];
    const root = {
      replaceChildren(...children: unknown[]) {
        shown = children;
      },
    };

    showStartupError(
      root as unknown as HTMLElement,
      "Error creating WebGL context.",
      doc as unknown as Document,
    );
    expect(shown).toEqual([created[0]]);
    expect(created[0]).toMatchObject({
      attributes: { role: "alert" },
      dataset: { testid: "startup-error" },
      textContent: "Oche couldn't start.\n\nError creating WebGL context.",
    });
  });
});
