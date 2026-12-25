import { DataError } from "../plain";
import { decodeSaveFile, encodeSaveFile, type Migration, type SaveFormat } from "../save-file";
import { type Profile, readProfile } from "./profile";

/**
 * The profile's file: a save envelope (`save-file.ts`) whose `data` is the `Profile`. It has a format
 * and versions of its own, so the run's and the profile's can change apart.
 *
 * Version 1 is the first (M4.T8), version 2 added the starting styles (`v1ToV2`), version 3 the
 * difficulty tiers and legs that can be lost and played again (`v2ToV3`), version 4 the daily runs
 * (`v3ToV4`), and version 5 the counted runs' IDs (`v4ToV5`). `fixtures/` holds a profile from each version,
 * and every one of them keeps loading.
 */
export const PROFILE_FORMAT = "oche-profile";
export const PROFILE_VERSION = 5;

/** The style every run was played with in version 1. Written out, so the migration stays as it is. */
const V2_STYLE = "house-darts";

/**
 * Version 1 to 2, the starting styles (M4.T4): the profile gains the runs won and lost with each style
 * (`Profile.styles`), and the style of the last run (`Profile.style`). There was one style before, so
 * every run that ended counts for it. Either field, which version 1 never wrote, is rejected with a
 * `DataError`, and data that isn't shaped like version 1 is passed on as it is, for the reader to reject.
 */
export function v1ToV2(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.totals)) return data;
  for (const field of ["styles", "style"]) {
    if (Object.hasOwn(data, field)) {
      throw new DataError(`save.data.${field}: version 1 has no such field`);
    }
  }
  const { runsWon: won, runsLost: lost } = data.totals;
  const styles = won === 0 && lost === 0 ? {} : { [V2_STYLE]: { won, lost } };
  return { ...data, styles, style: V2_STYLE };
}

/** The tier every run up to version 2 was played on. Written out, so the migration stays as it is. */
const V3_TIER = "thursday";

/**
 * Version 2 to 3, the difficulty tiers (M4.T6): the profile gains the runs won and lost on each tier
 * (`Profile.tiers`), all of them on the one that plays the ladder as it was, and that tier and the hints
 * for the next run (`Profile.tier`, `Profile.hints`). What was counted of a run changes its form:
 * - `legs` were the finished legs, a lost last one among them while its loss could be taken back, which
 *   `left` said. They are the won ones now;
 * - `lostTo`, whom that leg was lost to, becomes `losses`, a list of one;
 * - `lostOn` says which leg the run was lost on. Where the last leg counted had been won before the run
 *   was lost, version 2 took the loss back once that leg was won again, and so does version 3.
 * A field version 2 never wrote is rejected with a `DataError`, and data that isn't shaped like version 2 is
 * passed on as it is, for the reader to reject.
 */
export function v2ToV3(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.totals)) return data;
  for (const field of ["tiers", "tier", "hints"]) {
    if (Object.hasOwn(data, field)) {
      throw new DataError(`save.data.${field}: version 2 has no such field`);
    }
  }
  const { runsWon: won, runsLost: lost } = data.totals;
  const tiers = won === 0 && lost === 0 ? {} : { [V3_TIER]: { won, lost } };
  const next = { ...data, tiers, tier: V3_TIER, hints: true };
  const { counted } = data;
  if (!isRecord(counted) || !Array.isArray(counted.runs)) return next;
  const runs = counted.runs.map((run: unknown, i) => {
    if (!isRecord(run)) return run;
    for (const field of ["lostOn", "losses"]) {
      if (Object.hasOwn(run, field)) {
        throw new DataError(`save.data.counted.runs[${i}].${field}: version 2 has no such field`);
      }
    }
    const { lostTo, ...rest } = run;
    if (lostTo === undefined || typeof run.legs !== "number") return run;
    const over = run.over === "lost";
    const again = over && run.left !== null;
    return {
      ...rest,
      legs: again ? run.legs - 1 : run.legs,
      lostOn: over ? Math.max(0, run.legs - 1) : null,
      losses: again ? [lostTo] : [],
    };
  });
  return { ...next, counted: { ...counted, runs } };
}

/**
 * Version 3 to 4, the daily run (M6.T1): the profile gains what was counted of the daily runs, and their
 * days (`Profile.daily`): none yet. Its floor is that of the other runs, as after a reset, so nothing
 * counts that began before it. A `daily` field, which version 3 never wrote, is rejected with a
 * `DataError`, and data that isn't shaped like version 3 is passed on as it is, for the reader to reject.
 */
export function v3ToV4(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.counted)) return data;
  if (Object.hasOwn(data, "daily")) {
    throw new DataError("save.data.daily: version 3 has no such field");
  }
  const { floor } = data.counted;
  return { ...data, daily: { since: floor, counted: { floor, runs: [] }, days: [] } };
}

/**
 * Version 4 to 5, the runs' IDs: what was counted of a run is kept under the run's ID (`CountedRun.id`) and
 * no longer beside its seed. The runs from before that have the ID that the run save's migration gives them
 * (`v14ToV15` in `run/save.ts`): their number and their seed. An `id`, which version 4 never wrote, is
 * rejected with a `DataError`, and data that isn't shaped like version 4 is passed on as it is, for the
 * reader to reject.
 */
export function v4ToV5(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.daily)) return data;
  const withIds = (counted: unknown, path: string): unknown => {
    if (!isRecord(counted) || !Array.isArray(counted.runs)) return counted;
    const runs = counted.runs.map((entry: unknown, i) => {
      if (!isRecord(entry)) return entry;
      if (Object.hasOwn(entry, "id")) {
        throw new DataError(`${path}.runs[${i}].id: version 4 has no such field`);
      }
      const { run, seed, ...rest } = entry;
      return typeof seed === "string" ? { run, id: `${run} ${seed}`, ...rest } : entry;
    });
    return { ...counted, runs };
  };
  return {
    ...data,
    counted: withIds(data.counted, "save.data.counted"),
    daily: { ...data.daily, counted: withIds(data.daily.counted, "save.data.daily.counted") },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `PROFILE_MIGRATIONS[v]` brings data of version `v` to version `v + 1`. */
export const PROFILE_MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({
  1: v1ToV2,
  2: v2ToV3,
  3: v3ToV4,
  4: v4ToV5,
});

const FORMAT: SaveFormat = Object.freeze({
  format: PROFILE_FORMAT,
  version: PROFILE_VERSION,
  migrations: PROFILE_MIGRATIONS,
});

/** Writes a profile as the text of its file. */
export function encodeProfile(profile: Profile): string {
  return encodeSaveFile(FORMAT, profile);
}

/**
 * Reads the text of a profile's file. Throws a `SaveError` that says what is wrong with it, a
 * `NewerSaveError` for one from a newer game. `format` is for tests of the migration path.
 */
export function decodeProfile(text: string, format: Partial<SaveFormat> = {}): Profile {
  return decodeSaveFile(text, { ...FORMAT, ...format }, (data) => readProfile(data, "save.data"));
}
