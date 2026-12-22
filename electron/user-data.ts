import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Why the game can't keep its files in `dir`, in the system's words, or null when it can. It makes
 * the folder and writes a file there, since Windows only tells by trying.
 *
 * Without the folder, Electron's single-instance lock fails exactly as it does for a second game,
 * so this has to come first.
 */
export function folderProblem(dir: string): string | null {
  const probe = join(dir, `.write-test-${process.pid}`);
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(probe, "");
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  try {
    rmSync(probe, { force: true });
  } catch {
    // A virus scanner is looking at it. An empty file left behind does no harm.
  }
  return null;
}
