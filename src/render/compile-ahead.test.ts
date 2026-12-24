import { describe, expect, it, vi } from "vitest";
import { compileAhead } from "./compile-ahead";

const driver = (...can: string[]) => ({
  extensions: { has: (name: string) => can.includes(name) },
});

describe("compileAhead", () => {
  it("compiles ahead on a driver that can do it side by side", () => {
    const compile = vi.fn();
    compileAhead(driver("KHR_parallel_shader_compile"), compile);
    expect(compile).toHaveBeenCalledOnce();
  });

  it("leaves it to the draws on any other, where it stalls the page later", () => {
    const compile = vi.fn();
    compileAhead(driver("OES_texture_float_linear"), compile);
    expect(compile).not.toHaveBeenCalled();
  });
});
