import { DEFAULT_SEED } from "../scenarios/registry";

/** What the URL asks a dev or test build to start. */
export interface LaunchParams {
  /** The scenario to load, or null for the normal game start. */
  readonly scenario: string | null;
  readonly seed: string;
}

/** Reads `?scenario=<name>&seed=<seed>`. A missing or empty seed falls back to the default. */
export function parseLaunchParams(search: string): LaunchParams {
  const params = new URLSearchParams(search);
  const seed = params.get("seed");
  return {
    scenario: params.get("scenario"),
    seed: seed === null || seed === "" ? DEFAULT_SEED : seed,
  };
}
