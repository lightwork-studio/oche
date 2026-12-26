/**
 * Text files that the player saves and opens, through what the browser has for it. The desktop build's page is
 * one, too, and shows the system's own windows for both, so neither needs a way out of its sandbox.
 */

/** Hands the player a file to save, as a download or through the system's window. */
export function saveTextFile(page: Document, name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = page.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser reads it after this. A minute is plenty, and then the page can forget it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type OpenedFile =
  | { readonly status: "read"; readonly text: string }
  /** Too long for what it is to be. Nothing of it was read. */
  | { readonly status: "too-long" }
  | { readonly status: "unreadable" }
  /**
   * The browser only opens its window for a key or the mouse. A gamepad's press is neither to it in every
   * browser.
   */
  | { readonly status: "refused" };

/**
 * Lets the player pick a file, of at most `most` bytes, and calls `done` with it. Never, if they pick none:
 * not every browser says so.
 */
export function openTextFile(page: Document, most: number, done: (file: OpenedFile) => void): void {
  const activation = page.defaultView?.navigator.userActivation;
  if (activation !== undefined && !activation.isActive) {
    done({ status: "refused" });
    return;
  }
  const input = page.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", () => {
    const [file] = input.files ?? [];
    if (file === undefined) return;
    if (file.size > most) {
      done({ status: "too-long" });
      return;
    }
    file
      .arrayBuffer()
      .then((data) => new TextDecoder("utf-8", { fatal: true }).decode(data))
      .then(
        (text) => done({ status: "read", text }),
        () => done({ status: "unreadable" }),
      );
  });
  input.click();
}
