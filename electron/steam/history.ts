import { DataError, readList, readNumber, readObject, readString } from "../../src/core/plain";

/**
 * What a copy of the saves has in it: the uploads it goes on from, by the start of the game that
 * made them (its `session`), with the number of the last one from each. The last entry is the
 * upload itself. As with commits, it tells a copy that goes on from another from one that was
 * played on beside it. Clocks aren't asked, since two PCs' clocks needn't agree.
 */
export type History = readonly Upload[];

export interface Upload {
  readonly session: string;
  /** Counts the uploads of the session, from 1. */
  readonly n: number;
}

/**
 * The most sessions a history goes back. A PC whose last sync is further back than that counts as
 * one with nothing in common, so its saves are joined the careful way (`mergeProfiles`).
 */
export const MAX_SESSIONS = 100;

const reach = (history: History, session: string): number =>
  history.find((u) => u.session === session)?.n ?? 0;

/** Whether `history` has `upload` in it. */
export function includes(history: History, upload: Upload | undefined): boolean {
  return upload !== undefined && reach(history, upload.session) >= upload.n;
}

/** Everything in either, with `last` at the end. */
export function union(a: History, b: History, last?: Upload): History {
  const sessions = new Map<string, number>();
  for (const { session, n } of [...a, ...b, ...(last === undefined ? [] : [last])]) {
    const known = sessions.get(session) ?? 0;
    // Set anew, it moves to the end.
    if (n > known) sessions.delete(session);
    sessions.set(session, Math.max(n, known));
  }
  return [...sessions].map(([session, n]) => ({ session, n })).slice(-MAX_SESSIONS);
}

/** Whether `point` is where `a` and `b` parted: both go on from it, and it has all they share. */
export function isWhereTheyParted(point: History, a: History, b: History): boolean {
  const head = point.at(-1);
  return (
    includes(a, head) &&
    includes(b, head) &&
    a.every(({ session, n }) => Math.min(n, reach(b, session)) <= reach(point, session))
  );
}

export function readHistory(value: unknown, path: string): History {
  const history = readList(
    value,
    path,
    (v, at) => {
      const u = readObject(v, at, ["session", "n"]);
      return {
        session: readString(u.session, `${at}.session`, { maxLength: 40 }),
        n: readNumber(u.n, `${at}.n`, { min: 1, integer: true }),
      };
    },
    MAX_SESSIONS,
  );
  if (new Set(history.map((u) => u.session)).size !== history.length) {
    throw new DataError(`${path} has a session twice`);
  }
  return history;
}
