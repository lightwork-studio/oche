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

/**
 * What `step` gives, or the error of `ended` once that fails. A step that fails first waits up to `graceMs` for
 * it: a program that ends closes its connections, and is heard to have ended only after that.
 */
export async function unlessEnded<T>(
  ended: Promise<never>,
  step: Promise<T>,
  graceMs = 3_000,
): Promise<T> {
  const failing = step.catch(async (error: unknown) => {
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, graceMs))]);
    throw error;
  });
  return Promise.race([ended, failing]);
}
