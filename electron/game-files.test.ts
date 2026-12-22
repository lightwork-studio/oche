import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  contentSecurityPolicy,
  gameFileHeaders,
  gameFilePath,
  isAllowedRequest,
} from "./game-files";

const ROOT = join("game", "dist");

describe("the game's files", () => {
  it("are found in the build, with the page at the root", () => {
    expect(gameFilePath(ROOT, "oche://game/")).toBe(join(ROOT, "index.html"));
    expect(gameFilePath(ROOT, "oche://game/assets/index-B6kv_1.js?x=1#y")).toBe(
      join(ROOT, "assets", "index-B6kv_1.js"),
    );
  });

  it("never lead out of the build", () => {
    for (const url of [
      "oche://game/%2e%2e/package.json",
      "oche://game/..%2Fpackage.json",
      "oche://game/..%5Cpackage.json",
      "oche://game/C:%5CWindows%5Cwin.ini",
      "oche://game/a:stream",
      "oche://game//server/share",
      "oche://game/%00",
      "oche://game/%",
      "oche://other/index.html",
      "file:///C:/Windows/win.ini",
      "https://example.invalid/",
    ]) {
      const path = gameFilePath(ROOT, url);
      // The URL parser drops plain `..` parts itself. What is left stays inside the build.
      expect(path === null || path === join(ROOT, "package.json"), `${url}: ${path}`).toBe(true);
    }
  });

  it("are all the page may load, with the data it makes itself", () => {
    const urls = ["oche://game/a.js", "data:image/png;base64,", "blob:oche://game/1"];
    expect(urls.every(isAllowedRequest)).toBe(true);
    const others = ["https://a.invalid/", "ws://a/", "file:///a", "blob:https://a/1", "oche://b/"];
    expect(others.some(isAllowedRequest)).toBe(false);
  });

  it("carry their type, and the page a policy that lets in only its own style", () => {
    const page = readFileSync("index.html");
    const style = /<style>([\s\S]*?)<\/style>/.exec(page.toString("utf8"))?.[1] ?? "";
    const hash = createHash("sha256").update(style.replace(/\r\n/g, "\n")).digest("base64");
    const headers = gameFileHeaders("index.html", page);
    expect(headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(headers["content-security-policy"]).toContain(`style-src 'self' 'sha256-${hash}'`);
    expect(gameFileHeaders("a.woff2", new Uint8Array())).toEqual({
      "content-type": "font/woff2",
      "x-content-type-options": "nosniff",
    });
  });

  it("carry the policy in every script too, since a worker goes by its own file's", () => {
    const headers = gameFileHeaders("assets/worker-B6kv_1.js", new Uint8Array());
    expect(headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(headers["content-security-policy"]).toBe(contentSecurityPolicy(""));
    expect(headers["content-security-policy"]).toContain("default-src 'none'; script-src 'self';");
  });

  it("have a policy without inline scripts, eval or a network", () => {
    const policy = contentSecurityPolicy("<style>a{}</style>");
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self';");
    expect(policy).not.toMatch(/unsafe|https?:|\*/);
  });
});
