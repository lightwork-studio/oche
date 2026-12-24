import { spawn } from "node:child_process";
import { once } from "node:events";

/**
 * ffmpeg turns the trailer's frames into films. It isn't part of this repository and nothing here downloads it:
 * install it and put it on the PATH, or name it in `OCHE_FFMPEG`. It needs the libx264 encoder.
 */
const FFMPEG = process.env.OCHE_FFMPEG ?? "ffmpeg";

export interface Ffmpeg {
  /** Hands it a frame, and waits while it has enough to do. */
  write(frame: Buffer): Promise<void>;
  /** Says that was all, and waits until the file is written. */
  end(): Promise<void>;
}

/** Starts ffmpeg with `args`, without a window. It replaces the file it writes. */
export function startFfmpeg(args: readonly string[]): Ffmpeg {
  const child = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    stdio: ["pipe", "ignore", "pipe"],
    windowsHide: true,
  });
  let said = "";
  child.stderr.on("data", (text: Buffer) => {
    said += text.toString();
  });
  // Why it stopped is in what it said, not in the pipe that broke.
  child.stdin.on("error", () => {});
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", (error) =>
      reject(
        new Error(
          `the trailer needs ffmpeg with libx264, on the PATH or named in OCHE_FFMPEG (${error.message})`,
        ),
      ),
    );
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(`ffmpeg failed (${code}): ${said.trim()}`)),
    );
  });
  // Whoever writes or ends hears of a failure. Until then it is no unhandled one.
  done.catch(() => {});
  return {
    async write(frame) {
      if (child.stdin.write(frame)) return;
      await Promise.race([once(child.stdin, "drain"), done]);
    },
    async end() {
      child.stdin.end();
      await done;
    },
  };
}

export async function ffmpeg(args: readonly string[]): Promise<void> {
  await startFfmpeg(args).end();
}

/** H.264 as Steam's guide wants it, in the colours every player assumes for HD. */
export function h264(crf: number, filters: readonly string[] = []): string[] {
  const colours = "bt709";
  return [
    [
      "-vf",
      [...filters, `scale=out_color_matrix=${colours}:out_range=tv`, "format=yuv420p"].join(),
    ],
    ["-c:v", "libx264", "-preset", "medium", "-crf", String(crf)],
    ["-colorspace", colours, "-color_primaries", colours, "-color_trc", colours],
    ["-color_range", "tv"],
  ].flat();
}
