import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { partSeconds } from "../../src/audio/score";
import { DEFAULT_SEED } from "../../src/scenarios/registry";
import { soundtrackOf } from "../../src/scenarios/store/soundtrack";
import { TRAILER } from "../../src/scenarios/store/trailer";
import type { AudioRequest } from "../../src/testing/audio-lab";
import { expect, scenarioUrl, test, waitForReady } from "../support";
import { ffmpeg, h264 } from "./ffmpeg";
import { type ClipNotes, clipOf, FPS, framesOf } from "./film";
import { CLIPS_DIR, STORE_DIR } from "./paths";

// Joins the filmed shots to the trailer: first without sound, then once more with the sound the game asked for
// in each shot, rendered by the game's own mixer. Nothing is played.

/** The music under the whole trailer, and the crowd that is there. */
const VENUE = "league-final";
const FADE_IN_S = 0.3;
const FADE_OUT_S = 0.6;

test("the trailer", async ({ page }) => {
  test.setTimeout(900_000);
  let frames = 0;
  const shots = TRAILER.map((shot) => {
    const file = `${clipOf(shot)}.json`;
    if (!existsSync(file))
      throw new Error(`"${shot.name}" isn't filmed yet: run pnpm store:trailer`);
    const notes = JSON.parse(readFileSync(file, "utf8")) as ClipNotes;
    expect(notes, `${shot.name} was filmed for another cut: run pnpm store:trailer`).toMatchObject({
      fps: FPS,
      frames: framesOf(shot),
    });
    const fromMs = (frames * 1000) / FPS;
    frames += notes.frames;
    return { fromMs, sounds: notes.sounds };
  });
  const seconds = frames / FPS;

  const list = `${CLIPS_DIR}list.txt`;
  writeFileSync(
    list,
    TRAILER.map((s) => `file '${clipOf(s)}.mp4'\n`.replaceAll("\\", "/")).join(""),
  );
  const silent = `${STORE_DIR}trailer-silent.mp4`;
  const out = seconds - FADE_OUT_S;
  await ffmpeg([
    ...["-f", "concat", "-safe", "0", "-i", list],
    ...h264(14, [`fade=t=in:d=${FADE_IN_S}`, `fade=t=out:st=${out}:d=${FADE_OUT_S}`]),
    ...["-movflags", "+faststart", silent],
  ]);

  await page.goto(scenarioUrl("board-default", DEFAULT_SEED));
  await waitForReady(page);
  const request: AudioRequest = {
    seconds,
    settings: { volume: 100, effects: 100, music: 70, crowd: 100 },
    crowd: 0.6,
    music: { venue: VENUE, from: 0, count: Math.ceil(seconds / partSeconds(VENUE)) },
    bed: VENUE,
    events: soundtrackOf(shots),
  };
  const wav = await page.evaluate((r) => window.__oche?.recordAudio(r) ?? "", request);
  const sound = `${CLIPS_DIR}sound.wav`;
  writeFileSync(sound, Buffer.from(wav, "base64"));
  await ffmpeg([
    ...["-i", silent, "-i", sound, "-c:v", "copy", "-c:a", "aac", "-b:a", "256k"],
    ...["-af", `afade=t=out:st=${out}:d=${FADE_OUT_S}`],
    ...["-movflags", "+faststart", `${STORE_DIR}trailer.mp4`],
  ]);

  const megabits = (statSync(silent).size * 8) / 1e6 / seconds;
  console.log(
    `${seconds.toFixed(1)} s, ${frames} frames, ${megabits.toFixed(1)} Mbps: ${STORE_DIR}`,
  );
});
