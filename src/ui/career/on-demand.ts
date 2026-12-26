/** Code that is loaded when it is needed, once. */
export interface OnDemand<T> {
  /** What was loaded, or null until it is there. */
  readonly now: T | null;
  /** Loads it, or waits for what is on its way already. After a failure the next call tries again. */
  load(): Promise<T>;
}

export function onDemand<T>(fetch: () => Promise<T>): OnDemand<T> {
  let now: T | null = null;
  let coming: Promise<T> | null = null;
  return {
    get now() {
      return now;
    },
    load() {
      coming ??= fetch().then(
        (loaded) => {
          now = loaded;
          return loaded;
        },
        (error: unknown) => {
          coming = null;
          throw error;
        },
      );
      return coming;
    },
  };
}
