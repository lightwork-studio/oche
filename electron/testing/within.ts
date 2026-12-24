/**
 * What `promise` gives, or an error that says `missed` once `ms` milliseconds are over. A test that waits for
 * something in this way says where it stopped, instead of only running into its own time limit.
 */
export async function within<T>(
  ms: number,
  missed: string | (() => string),
  promise: Promise<T>,
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const what = typeof missed === "string" ? missed : missed();
      reject(new Error(`${what} within ${ms / 1000} s`));
    }, ms);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}
