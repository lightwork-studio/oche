import { rmSync } from "node:fs";
import { SHOTS_DIR } from "./paths";

/** Global setup: start every run with an empty shots folder, so no stale screenshot survives. */
export default function clearShots(): void {
  rmSync(SHOTS_DIR, { recursive: true, force: true });
}
