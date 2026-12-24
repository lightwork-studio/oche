import { mkdirSync, writeFileSync } from "node:fs";
import { DEFAULT_SEED } from "../../src/scenarios/registry";
import { TRAILER } from "../../src/scenarios/store/trailer";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "../support";
import { h264, startFfmpeg } from "./ffmpeg";
import { type ClipNotes, clipOf, FPS, framesOf } from "./film";
import { CLIPS_DIR } from "./paths";

// The trailer's shots, one silent film each. The game's clock stands still but for the step to the next frame,
// so a slow PC takes longer and makes the same film. Frames go straight to ffmpeg, and none stays on disk.

for (const shot of TRAILER) {
  test(`${shot.name} (${shot.ms} ms)`, async ({ page }) => {
    const frames = framesOf(shot);
    test.setTimeout(60_000 + frames * 5000);
    mkdirSync(CLIPS_DIR, { recursive: true });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(scenarioUrl(shot.scenario, shot.seed ?? DEFAULT_SEED));
    await waitForReady(page);
    await advance(page, shot.fromMs);
    const { clock, run } = await readState(page);
    // A leg outside a run is a scenario's alone. No player sees one.
    if (shot.scenario !== "store-art") expect(run, `${shot.scenario} shows a run`).not.toBeNull();
    const from = clock.timeMs;

    const film = startFfmpeg([
      ...["-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-"],
      ...h264(10),
      `${clipOf(shot)}.mp4`,
    ]);
    for (let i = 0; i < frames; i++) {
      if (i > 0) await advance(page, 1000 / FPS);
      await drawFrame(page);
      await film.write(
        await page.screenshot({
          type: "jpeg",
          quality: 100,
          animations: "disabled",
          caret: "hide",
        }),
      );
    }
    await film.end();

    const { sounds } = await readState(page);
    const notes: ClipNotes = {
      fps: FPS,
      frames,
      sounds: sounds
        .filter((s) => s.atMs >= from)
        .map((s) => ({ ...s, atMs: Math.round(s.atMs - from) })),
    };
    writeFileSync(`${clipOf(shot)}.json`, JSON.stringify(notes, null, 2));
  });
}
