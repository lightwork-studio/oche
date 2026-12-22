import { createHash } from "node:crypto";
import { extname, join } from "node:path";

/**
 * The game's own files on their own scheme, `oche://game/`. The page has a real origin that way,
 * which `file://` pages lack, and it can reach the packaged build and nothing else on the disk.
 */
export const GAME_SCHEME = "oche";
export const GAME_ORIGIN = `${GAME_SCHEME}://game`;

/** Whether `url` is one of the game's own pages or files. */
export function isGameUrl(url: string): boolean {
  return url.startsWith(`${GAME_ORIGIN}/`);
}

/** Whether the page may load `url`: the game's files, and data it made itself. Never a network. */
export function isAllowedRequest(url: string): boolean {
  return isGameUrl(url) || url.startsWith("data:") || url.startsWith(`blob:${GAME_ORIGIN}/`);
}

/** The file in `root` that `url` asks for, or null when it asks for anything else. */
export function gameFilePath(root: string, url: string): string | null {
  if (!isGameUrl(url)) return null;
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname);
  } catch {
    return null;
  }
  const parts = (path === "/" ? "/index.html" : path).slice(1).split("/");
  // Plain names only: no "..", no hidden files, no drive, stream or backslash.
  if (!parts.every((part) => /^[\w-][\w. -]*$/.test(part))) return null;
  return join(root, ...parts);
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".html": "text/html; charset=utf-8",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".wav": "audio/wav",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

/**
 * The headers for the file at `path` with `data`. A page also gets its content security policy, and
 * so does a script: a worker, such as the one that makes the sounds, goes by its own file's policy
 * and not by the page's.
 */
export function gameFileHeaders(path: string, data: Uint8Array): Record<string, string> {
  const extension = extname(path).toLowerCase();
  const headers: Record<string, string> = {
    "content-type": CONTENT_TYPES[extension] ?? "application/octet-stream",
    "x-content-type-options": "nosniff",
  };
  if (extension === ".html") {
    headers["content-security-policy"] = contentSecurityPolicy(new TextDecoder().decode(data));
  } else if (extension === ".js") {
    headers["content-security-policy"] = contentSecurityPolicy("");
  }
  return headers;
}

/**
 * What a page of the game, or a worker, may load and run: its own files, and images and models it unpacks in
 * memory (`data:` and `blob:`). No inline script, no `eval`, nothing from a network. The page's own
 * inline `<style>` is allowed by its hash, so no other one can get in.
 */
export function contentSecurityPolicy(html: string): string {
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(
    // The browser hashes the text after it turned every line end into a line feed.
    ([, text = ""]) => `'sha256-${sha256(text.replace(/\r\n?/g, "\n"))}'`,
  );
  return [
    "default-src 'none'",
    "script-src 'self'",
    ["style-src 'self'", ...styles].join(" "),
    "font-src 'self'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "connect-src 'self' data: blob:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("base64");
}
