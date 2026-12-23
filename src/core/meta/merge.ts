import type { RunState } from "../run/run";
import {
  type Bests,
  COUNTED_RUNS,
  type CountedRun,
  type DartTotals,
  type Earned,
  MAX_ENTRIES,
  nextRunNumber,
  type Profile,
  type Tally,
  type Totals,
} from "./profile";

/**
 * Joining the profiles of a player who played on two PCs.
 *
 * Both go on from one they had in common (`base`), so each says what its PC added since. Totals add
 * up: what the other has, and what this one added to `base`. Bests take the better one, and unlocks
 * and achievements are everything either has. A side that reset the profile took away what `base`
 * had, and that stays away, while what the other earned since still counts.
 *
 * When nobody knows what the two had in common, adding would count the shared part twice. Then each
 * total is the higher of the two. That can be less than was played, but never less than either side
 * shows.
 *
 * **Runs** are known by number and seed (`profile.ts`). Runs of the two PCs may have the same number,
 * so one of `ours` that has another's number gets a new one, after all others. The run that will be
 * at the oche, `kept`, always goes on counting: it gets a new number too if its own is too old, and
 * the answer says which it has now.
 *
 * Both PCs may have gone on with the same run. The darts of both were thrown, so both count, and if
 * both finished it, it is one run started and two finished. What is counted of it from now on goes by
 * the side it is kept from, or else by the one that came further.
 */
export function mergeProfiles(
  base: Profile | null,
  ours: Profile,
  theirs: Profile,
  kept: KeptRun | null = null,
): MergedProfile {
  const count = (b: number | undefined, o: number, t: number): number =>
    base === null ? Math.max(o, t) : clamp(t + o - (b ?? 0));
  const { counted, number } = mergeCounted(ours, theirs, kept);
  return {
    number,
    profile: {
      counted,
      totals: mapFields(theirs.totals, (f) =>
        count(base?.totals[f], ours.totals[f], theirs.totals[f]),
      ),
      bests: mergeBests(base?.bests ?? null, ours.bests, theirs.bests),
      finishes: mergeTables(base?.finishes, ours.finishes, theirs.finishes, (b, o = 0, t = 0) =>
        count(b, o, t),
      ),
      opponents: mergeTables(
        base?.opponents,
        ours.opponents,
        theirs.opponents,
        (b, o = NO_TALLY, t = NO_TALLY) => ({
          won: count(b?.won, o.won, t.won),
          lost: count(b?.lost, o.lost, t.lost),
        }),
      ),
      unlocks: mergeEarned(base?.unlocks ?? [], ours.unlocks, theirs.unlocks),
      achievements: mergeEarned(base?.achievements ?? [], ours.achievements, theirs.achievements),
    },
  };
}

/** The run that stays, and which side has it as it is. */
export interface KeptRun extends Pick<RunState, "number" | "seed"> {
  readonly from: "ours" | "theirs";
}

export interface MergedProfile {
  readonly profile: Profile;
  /** The number the kept run has now, or null when there is none. */
  readonly number: number | null;
}

/** What goes down when a lost leg is won after all (`countRun`), so it says nothing about age. */
const TAKEN_BACK: readonly (keyof Totals)[] = ["runsLost", "legsLost"];

/** Whether `newer` has everything that is in `older`, as a profile that was played on has. */
export function continuesProfile(older: Profile, newer: Profile): boolean {
  const has = (list: readonly Earned[], had: readonly Earned[]): boolean =>
    had.every((e) => list.some((other) => other.id === e.id));
  return (
    fieldsOf(older.totals).every(
      (f) => TAKEN_BACK.includes(f) || newer.totals[f] >= older.totals[f],
    ) &&
    has(newer.unlocks, older.unlocks) &&
    has(newer.achievements, older.achievements)
  );
}

/**
 * Whether `newer` came out of `older`: by playing on, or by a reset, which puts the floor at or over
 * every run `older` knows. Otherwise something was lost in between, such as a damaged file.
 */
export function descendsFrom(older: Profile, newer: Profile): boolean {
  return continuesProfile(older, newer) || newer.counted.floor >= lastRun(older);
}

/**
 * Whether `a` and `b` were surely started apart, on PCs that never shared a profile. What they have in
 * common is then a new profile. Both still have to know every run they ever counted, and none of
 * them may be the same. Seeds tell, since a run's number may have changed.
 */
export function areStrangers(a: Profile, b: Profile): boolean {
  const shared = a.counted.runs.some((r) => b.counted.runs.some((other) => other.seed === r.seed));
  return a.counted.floor === 0 && b.counted.floor === 0 && !shared;
}

const NO_TALLY: Tally = Object.freeze({ won: 0, lost: 0 });

const lastRun = (profile: Profile): number => nextRunNumber(profile) - 1;

function clamp(value: number): number {
  return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value));
}

function fieldsOf<T extends object>(value: T): (keyof T)[] {
  return Object.keys(value) as (keyof T)[];
}

function mapFields<T extends object>(shape: T, of: (field: keyof T) => T[keyof T]): T {
  return Object.fromEntries(fieldsOf(shape).map((f) => [f, of(f)])) as T;
}

/** Of a best that only one side changed since `base`, that side's. Otherwise the better one. */
function mergeBests(base: Bests | null, ours: Bests, theirs: Bests): Bests {
  const pick = <T>(b: T | undefined, o: T, t: T, better: (o: T, t: T) => T): T =>
    base !== null && o === b ? t : base !== null && t === b ? o : better(o, t);
  const { leg, ...rest } = theirs;
  return {
    ...mapFields(rest, (f) => pick(base?.[f], ours[f], theirs[f], Math.max)),
    leg: pick(base?.leg, ours.leg, leg, (o, t) =>
      o === null ? t : t === null ? o : Math.min(o, t),
    ),
  };
}

function mergeTables<T>(
  base: Readonly<Record<string, T>> | undefined,
  ours: Readonly<Record<string, T>>,
  theirs: Readonly<Record<string, T>>,
  merge: (b: T | undefined, o: T | undefined, t: T | undefined) => T,
): Readonly<Record<string, T>> {
  const own = (table: Readonly<Record<string, T>> | undefined, key: string): T | undefined =>
    table !== undefined && Object.hasOwn(table, key) ? table[key] : undefined;
  // What `theirs` reset doesn't come back as an entry of nothing.
  const added = Object.keys(ours).filter(
    (key) =>
      !Object.hasOwn(theirs, key) &&
      JSON.stringify(own(base, key)) !== JSON.stringify(own(ours, key)),
  );
  const keys = [...Object.keys(theirs), ...added].slice(0, MAX_ENTRIES);
  return Object.fromEntries(
    keys.map((key) => [key, merge(own(base, key), own(ours, key), own(theirs, key))]),
  );
}

/** Everything either side has, but for what one of them took away from `base`. */
function mergeEarned(
  base: readonly Earned[],
  ours: readonly Earned[],
  theirs: readonly Earned[],
): readonly Earned[] {
  const has = (list: readonly Earned[], { id }: Earned): boolean => list.some((e) => e.id === id);
  return [
    ...theirs.filter((e) => has(ours, e) || !has(base, e)),
    ...ours.filter((e) => !has(theirs, e) && !has(base, e)),
  ].slice(0, MAX_ENTRIES);
}

function mergeCounted(
  ours: Profile,
  theirs: Profile,
  kept: KeptRun | null,
): { readonly counted: Profile["counted"]; readonly number: number | null } {
  let last = Math.max(lastRun(ours), lastRun(theirs), kept?.number ?? 0);
  const isKept = (r: CountedRun): boolean => r.run === kept?.number && r.seed === kept.seed;
  let runs = [...theirs.counted.runs];
  /** The kept run's number, once it is known to be taken or too old. */
  let number = kept?.number ?? null;
  const keptIsTheirs = runs.some(isKept);
  for (const run of ours.counted.runs) {
    const same = runs.findIndex((r) => r.run === run.run && r.seed === run.seed);
    const twin = runs[same];
    if (twin !== undefined) {
      runs[same] = !isKept(run) ? further(twin, run) : kept?.from === "ours" ? run : twin;
    } else if (runs.some((r) => r.run === run.run)) {
      last++;
      runs.push({ ...run, run: last });
      if (isKept(run) && !keptIsTheirs) number = last;
    } else {
      runs.push(run);
    }
  }
  let floor = Math.max(ours.counted.floor, theirs.counted.floor);
  /** The number under which the list has no room: the last of those that have to go. */
  const cut = (): number => {
    const over = runs.length - COUNTED_RUNS;
    const sorted = runs.map((r) => r.run).sort((a, b) => a - b);
    return Math.max(floor, over > 0 ? (sorted[over - 1] ?? 0) : 0);
  };
  if (kept !== null && number !== null) {
    const at = runs.findIndex((r) => r.run === number && r.seed === kept.seed);
    const entry = runs[at];
    // Another run may have its number without this one having been counted at all.
    const taken = entry === undefined && runs.some((r) => r.run === number);
    if (taken || number <= cut()) {
      last++;
      number = last;
      if (entry !== undefined) runs[at] = { ...entry, run: number };
    }
  }
  floor = cut();
  runs = runs.filter((r) => r.run > floor).sort((a, b) => a.run - b.run);
  return { counted: { floor, runs }, number };
}

/** Of one run counted on both sides, the one that came further. */
function further(a: CountedRun, b: CountedRun): CountedRun {
  const far = (r: CountedRun): number => r.legs * 2 + (r.over === null ? 0 : 1);
  if (far(a) !== far(b)) return far(a) > far(b) ? a : b;
  return { ...a, left: mostOf(a.left, b.left) };
}

function mostOf(a: DartTotals | null, b: DartTotals | null): DartTotals | null {
  if (a === null || b === null) return a ?? b;
  return mapFields(a, (f) => Math.max(a[f], b[f]));
}
