/**
 * The value kept under `key`, made with `create` the first time. `kept` holds at most `most` entries and lets
 * go of the one that wasn't asked for the longest, so what is in use stays however much comes and goes beside it.
 * A map that is used with this takes its entries from nowhere else: their order says when each was asked for.
 */
export function recent<K, V>(kept: Map<K, V>, key: K, most: number, create: () => V): V {
  const value = kept.has(key) ? (kept.get(key) as V) : create();
  // Asked for last, so at the end.
  kept.delete(key);
  kept.set(key, value);
  for (const oldest of kept.keys()) {
    if (kept.size <= most) break;
    kept.delete(oldest);
  }
  return value;
}
