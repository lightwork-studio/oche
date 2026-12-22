/** The commit the shell was built from, which `electron/build.ts` puts here. */
declare const __OCHE_COMMIT__: string;

/**
 * The window's title, with the version and the commit it was built from. Anyone can download a
 * build of the current code, so a report about one has to say which it was.
 */
export function windowTitle(version: string, commit = __OCHE_COMMIT__): string {
  return `Oche ${version} (${commit})`;
}
