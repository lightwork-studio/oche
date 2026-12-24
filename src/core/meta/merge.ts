import { daysWithin, joinDays } from "./daily";
import {
  type Bests,
  type Earned,
  lastOf,
  MAX_ENTRIES,
  nextRunNumber,
  type Profile,
  type Tally,
} from "./profile";

type Tallies = Readonly<Record<string, Tally>>;

/**
 * Joining the profiles of two PCs that were both played on.
 *
 * One of them stays as it is, with the runs it has counted. The other one gives it only what can never
 * count twice: what it has earned, its better bests, and each total where its own is higher. Nothing
 * is ever added up, since nobody can say for sure what the two have in common. So the totals can be
 * lower than what was played on both, but never higher, and never lower than either showed. The next run
 * is offered with the style, the tier and the hints of the one that stays.
 *
 * **The daily runs.** Their days are joined in the same way (`joinDays`). The daily run itself isn't brought
 * from PC to PC as the other run is: each PC keeps its own, whichever profile stays. The one that stays
 * may not know the daily run of the other's PC, which would then count once more. So unless both counted
 * the same daily runs, none of them counts on, here or there. It can be played on, and still improve its
 * day's best.
 */
export function joinProfiles(stays: Profile, other: Profile): Profile {
  const joinTallies = (a: Tallies, b: Tallies): Tallies =>
    joinTables(a, b, (x, y) => ({
      won: Math.max(x.won, y.won),
      lost: Math.max(x.lost, y.lost),
    }));
  return {
    counted: stays.counted,
    totals: mapFields(stays.totals, (f) => Math.max(stays.totals[f], other.totals[f])),
    bests: joinBests(stays.bests, other.bests),
    finishes: joinTables(stays.finishes, other.finishes, Math.max),
    opponents: joinTallies(stays.opponents, other.opponents),
    styles: joinTallies(stays.styles, other.styles),
    tiers: joinTallies(stays.tiers, other.tiers),
    style: stays.style,
    tier: stays.tier,
    hints: stays.hints,
    unlocks: joinEarned(stays.unlocks, other.unlocks),
    achievements: joinEarned(stays.achievements, other.achievements),
    daily: joinDaily(stays.daily, other.daily),
  };
}

function joinDaily(stays: Profile["daily"], other: Profile["daily"]): Profile["daily"] {
  const floor = Math.max(lastOf(stays.counted), lastOf(other.counted));
  return {
    since: Math.max(stays.since, other.since),
    counted: same(stays.counted, other.counted) ? stays.counted : { floor, runs: [] },
    days: joinDays(stays.days, other.days),
  };
}

/**
 * Whether `profile` has nothing that `other` lacks: nothing earned, no better best, no higher total, and no
 * daily run.
 */
export function isWithin(profile: Profile, other: Profile): boolean {
  const joined = joinProfiles(other, profile);
  return (
    hasAll(other.unlocks, profile.unlocks) &&
    hasAll(other.achievements, profile.achievements) &&
    daysWithin(profile.daily.days, other.daily.days) &&
    same([joined.totals, joined.bests], [other.totals, other.bests]) &&
    same(
      [joined.finishes, joined.opponents, joined.styles, joined.tiers],
      [other.finishes, other.opponents, other.styles, other.tiers],
    )
  );
}

/** Whether `newer` has everything that is in `older`, as a profile that was played on has. */
export function continuesProfile(older: Profile, newer: Profile): boolean {
  return (
    fieldsOf(older.totals).every(
      // These go down when a lost leg is won after all (`countRun`).
      (f) => f === "runsLost" || f === "legsLost" || newer.totals[f] >= older.totals[f],
    ) &&
    hasAll(newer.unlocks, older.unlocks) &&
    hasAll(newer.achievements, older.achievements)
  );
}

/**
 * Whether `newer`, which came out of `older`, was reset since. A reset lets go of every run counted
 * (`resetProfile`), and the runs' numbers go on while their total starts again. No play does both.
 */
export function resetSince(older: Profile, newer: Profile): boolean {
  const last = (profile: Profile): number => nextRunNumber(profile) - 1;
  const uncounted = (profile: Profile): number => last(profile) - profile.totals.runs;
  return newer.counted.floor >= last(older) && uncounted(newer) > uncounted(older);
}

function hasAll(list: readonly Earned[], wanted: readonly Earned[]): boolean {
  return wanted.every((e) => list.some((other) => other.id === e.id));
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

function fieldsOf<T extends object>(value: T): (keyof T)[] {
  return Object.keys(value) as (keyof T)[];
}

function mapFields<T extends object>(shape: T, of: (field: keyof T) => T[keyof T]): T {
  return Object.fromEntries(fieldsOf(shape).map((f) => [f, of(f)])) as T;
}

/** The better of each: the higher, but for the shortest leg. */
function joinBests(a: Bests, b: Bests): Bests {
  const { leg, ...rest } = a;
  return {
    ...a,
    ...mapFields(rest, (f) => Math.max(a[f], b[f])),
    leg: leg === null || b.leg === null ? (leg ?? b.leg) : Math.min(leg, b.leg),
  };
}

function joinTables<T>(
  stays: Readonly<Record<string, T>>,
  other: Readonly<Record<string, T>>,
  join: (a: T, b: T) => T,
): Readonly<Record<string, T>> {
  const own = (table: Readonly<Record<string, T>>, key: string): T | undefined =>
    Object.hasOwn(table, key) ? table[key] : undefined;
  const joined = new Map(Object.entries(stays));
  for (const [key, theirs] of Object.entries(other)) {
    const ours = own(stays, key);
    if (ours !== undefined) joined.set(key, join(ours, theirs));
    else if (joined.size < MAX_ENTRIES) joined.set(key, theirs);
  }
  return Object.fromEntries(joined);
}

/** Everything either has, each in the earlier of the two runs. */
function joinEarned(stays: readonly Earned[], other: readonly Earned[]): readonly Earned[] {
  const joined = stays.map((e) => {
    const twin = other.find(({ id }) => id === e.id);
    return twin !== undefined && twin.run < e.run ? twin : e;
  });
  const more = other.filter((e) => !stays.some(({ id }) => id === e.id));
  return [...joined, ...more].slice(0, MAX_ENTRIES);
}
