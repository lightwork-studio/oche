import { spawn } from "node:child_process";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { APP_DIR, withDesktop } from "./desktop-game";

// Temporary: how often a second start crashes.
const STARTS = 200;

function second(dir: string): Promise<{ code: number | null; early: boolean }> {
  return new Promise((resolve) => {
    let output = "";
    const child = spawn(
      join(APP_DIR, "Oche.exe"),
      [
        `--user-data-dir=${dir}`,
        "--remote-debugging-port=0",
        "--use-angle=swiftshader",
        "--enable-unsafe-swiftshader",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
    });
    child.once("close", (code) => resolve({ code, early: output.includes("PROBE early") }));
  });
}

for (const atOnce of [1, 8]) {
  test(`measure ${atOnce} at once`, async () => {
    test.setTimeout(900_000);
    await withDesktop(async (desktop) => {
      desktop.put(
        "settings/display.json",
        JSON.stringify({
          version: 1,
          mode: "windowed",
          windowed: { width: 960, height: 540 },
          vsync: true,
        }),
      );
      const { page } = await desktop.start();
      await expect(page.getByTestId("title-name")).toHaveText("Oche", { timeout: 60_000 });
      const counts: Record<string, number> = {};
      const began = Date.now();
      for (let done = 0; done < STARTS; done += atOnce) {
        const ends = await Promise.all(Array.from({ length: atOnce }, () => second(desktop.dir)));
        for (const { code, early } of ends) {
          const key = `${code === null ? "null" : `0x${code.toString(16)}`}${early ? " before ready" : ""}`;
          counts[key] = (counts[key] ?? 0) + 1;
        }
      }
      console.log(
        `MEASURED ${process.env.MAIN}, ${atOnce} at once, ${STARTS} starts, ${Date.now() - began} ms: ${JSON.stringify(counts)}`,
      );
      await expect(page.getByTestId("title-name")).toBeVisible();
    });
  });
}
