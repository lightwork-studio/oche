import { calendar } from "../tour/calendar";
import type { EventKind, EventPlan } from "../tour/types";

/**
 * The events that can have a name of the player's, by their key. That is the event's ID without the season, so
 * a name holds for every year and in every career, or the name of a whole series ("floor"), whose events go on
 * having their number after it. Qualifiers follow what they lead to.
 */
export interface NamedEvent {
  readonly key: string;
  /** What the game calls it. */
  readonly invented: string;
  /** Whether it is a whole series. */
  readonly series: boolean;
  readonly kind: EventKind;
}

const SERIES: readonly { readonly key: string; readonly kinds: readonly EventKind[] }[] = [
  { key: "floor", kinds: ["floor"] },
  { key: "continental", kinds: ["continental"] },
  { key: "thursday", kinds: ["thursday", "thursday-final"] },
  { key: "challenge", kinds: ["challenge"] },
  { key: "next", kinds: ["next"] },
  { key: "school", kinds: ["school-first", "school-final"] },
  { key: "pub", kinds: ["pub"] },
];

/** Those that only have the name of their series: a day of the School, a night in the pub. */
const ONLY_SERIES: ReadonlySet<EventKind> = new Set(["school-first", "school-final", "pub"]);

/** The key of the series an event belongs to, or null for one that stands alone. */
export function seriesOf(kind: EventKind): string | null {
  return SERIES.find(({ kinds }) => kinds.includes(kind))?.key ?? null;
}

/** "Floor Event 3" and "The Thursday Eight: Night 3" without what tells one of them from the next. */
const stemOf = (name: string): string => name.replace(/(:.*| \d+)$/, "");

export function keyOf({ id }: Pick<EventPlan, "id">): string {
  return id.slice(id.indexOf(":") + 1);
}

const invented: ReadonlyMap<string, NamedEvent> = (() => {
  const plans = calendar(1).filter(({ kind }) => kind !== "qualifier");
  const series = SERIES.flatMap(({ key, kinds }): readonly NamedEvent[] => {
    const plan = plans.find(({ kind }) => kinds.includes(kind));
    if (plan === undefined) return [];
    return [{ key, invented: stemOf(plan.name), series: true, kind: plan.kind }];
  });
  const single = plans
    .filter(({ kind }) => !ONLY_SERIES.has(kind))
    .map((plan) => ({
      key: keyOf(plan),
      invented: plan.name,
      series: false,
      kind: plan.kind,
    }));
  return new Map([...series, ...single].map((e) => [e.key, e]));
})();

/** Everything that can have a name, the series first and then a season's events in their order. */
export const NAMED_EVENTS: readonly NamedEvent[] = [...invented.values()];

export function namedEvent(key: string): NamedEvent | null {
  return invented.get(key) ?? null;
}

/** Under which key an event of the calendar gets its name: its own, its series' or that of what it leads to. */
export function nameKeyOf(plan: EventPlan): string {
  if (plan.kind === "qualifier" && plan.feeds !== undefined) return keyOf({ id: plan.feeds });
  return ONLY_SERIES.has(plan.kind) ? (seriesOf(plan.kind) ?? "") : keyOf(plan);
}

/** What an event of the calendar is called with the player's names, by key. */
export function eventCalled(plan: EventPlan, names: ReadonlyMap<string, string>): string {
  if (plan.kind === "qualifier" && plan.feeds !== undefined) {
    const to = namedEvent(keyOf({ id: plan.feeds }));
    if (to === null) return plan.name;
    return `${calledBy(to, names)}${plan.name.slice(to.invented.length)}`;
  }
  const event = namedEvent(keyOf(plan));
  if (event !== null) return calledBy(event, names);
  // A day of a series that only has a name as a whole.
  const series = namedEvent(seriesOf(plan.kind) ?? "");
  const name = series === null ? undefined : names.get(series.key);
  return series === null || name === undefined
    ? plan.name
    : `${name}${plan.name.slice(series.invented.length)}`;
}

/** What an event or a series is called: by a name of its own, by its series' with its number, or as ever. */
export function calledBy(event: NamedEvent, names: ReadonlyMap<string, string>): string {
  const own = names.get(event.key);
  if (own !== undefined) return own;
  const series = event.series ? null : namedEvent(seriesOf(event.kind) ?? "");
  const name = series === null ? undefined : names.get(series.key);
  return series === null || name === undefined
    ? event.invented
    : `${name}${event.invented.slice(series.invented.length)}`;
}
