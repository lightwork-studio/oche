import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainEvent,
  ipcMain,
  Menu,
  protocol,
  screen,
  session,
  utilityProcess,
} from "electron";
import type { Haste, TextStorage } from "../src/platform/storage";
import { createCrashes } from "./crashes";
import {
  contentSize,
  createDisplayController,
  currentResolution,
  DISPLAY_FILE,
  type DisplayOptions,
  parseDisplay,
} from "./display";
import { createFileStore } from "./file-store";
import {
  GAME_ORIGIN,
  GAME_SCHEME,
  gameFileHeaders,
  gameFilePath,
  isAllowedRequest,
  isGameUrl,
} from "./game-files";
import { CHANNELS, type Reply } from "./ipc";
import { leave } from "./leave";
import { answerOn, isAnswered, pipeOf } from "./other-game";
import { type SteamBridge, startSteam } from "./steam/bridge";
import { createSteamClient } from "./steam/client";
import { steamAppId } from "./steam/config";
import { folderProblem } from "./user-data";
import { windowTitle } from "./version";

/**
 * The desktop shell: one window that shows the packaged web build, the files its saves and
 * settings are kept in, and the display options. The game itself runs in the page, sandboxed,
 * and reaches this process only through `preload.ts`.
 */

// The build puts this file in `dist-electron/`, next to the web build's `dist/`.
const GAME_DIR = join(import.meta.dirname, "../dist");
const PRELOAD = join(import.meta.dirname, "preload.cjs");

// The process that talks to Steam, and the native library it loads. The package has that beside the
// game's own archive.
const STEAM_WORKER = join(import.meta.dirname, "steam.js");
const STEAM_LIBRARY = app.isPackaged
  ? join(process.resourcesPath, "steam")
  : join(import.meta.dirname, "../node_modules/steamworks.js/dist/win64");

// The player's folder. A development run has its own, so it never touches real saves, and
// `--user-data-dir` gives a test its own too. Chromium's caches stay out of the way in `browser/`.
const USER_DATA =
  app.commandLine.getSwitchValue("user-data-dir") ||
  join(app.getPath("appData"), app.isPackaged ? "Oche" : "Oche Dev");
app.setPath("userData", USER_DATA);
app.setPath("sessionData", join(USER_DATA, "browser"));

const saves = createFileStore({ dir: join(USER_DATA, "saves"), extension: ".save" });
const settings = createFileStore({ dir: join(USER_DATA, "settings"), extension: ".json" });

/** The stored display options, or the defaults while another program holds their file. */
function storedDisplay(): StoredDisplay {
  try {
    return { options: parseDisplay(settings.read(DISPLAY_FILE)), unread: false };
  } catch {
    return { options: parseDisplay(null), unread: true };
  }
}

interface StoredDisplay {
  readonly options: DisplayOptions;
  /** Whether there are options that couldn't be read, so they mustn't be written over. */
  readonly unread: boolean;
}

const problem = folderProblem(USER_DATA);
if (problem !== null) {
  fail(
    "Oche can't start",
    `Oche keeps its saves and settings in this folder, and can't write to it:\n\n${USER_DATA}\n\n${problem}`,
  );
} else if (!app.requestSingleInstanceLock()) {
  void leaveToOther();
} else {
  const display = storedDisplay();
  const pipe = answerOn(pipeOf(USER_DATA));
  if (!display.options.vsync) {
    // Chromium only reads these as it starts, so a change of VSync takes a restart.
    app.commandLine.appendSwitch("disable-gpu-vsync");
    app.commandLine.appendSwitch("disable-frame-rate-limit");
  }
  // Chromium keeps a page from drawing for good once the graphics driver has crashed twice. That is
  // meant for websites. Here it would leave the game running behind a frozen picture.
  app.disableDomainBlockingFor3DAPIs();
  protocol.registerSchemesAsPrivileged([
    {
      scheme: GAME_SCHEME,
      // From the second start on, Chromium takes the game's code compiled from its cache.
      privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true },
    },
  ]);
  // No page may leave the game, open a window or embed another page, whichever page it is.
  app.on("web-contents-created", (_event, contents) => {
    const stay = (event: { url: string; preventDefault(): void }): void => {
      if (!isGameUrl(event.url)) event.preventDefault();
    };
    contents.on("will-navigate", stay);
    contents.on("will-redirect", stay);
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    // WebRTC passes by the request filter and the security policy. This keeps it to the proxy, and
    // the proxy leads nowhere (`guardSession`).
    contents.setWebRTCIPHandlingPolicy("disable_non_proxied_udp");
  });
  app.on("window-all-closed", () => app.quit());
  // The page is gone and has saved. Chromium can take a while to end after this on a busy PC, and
  // a player who starts the game again in that time should get it.
  app.on("will-quit", () => {
    pipe.close();
    app.releaseSingleInstanceLock();
  });
  // No menu: its shortcuts reload the page and open the developer tools.
  Menu.setApplicationMenu(null);
  void app.whenReady().then(async () => {
    await guardSession();
    // Before the page reads its saves, so that it finds the ones from the player's other PCs.
    openGame(display, await openSteam());
  });
}

/**
 * Ends this start, because it didn't get the lock. Two games writing the same saves would overwrite
 * each other, so the second one hands over to the first, which comes to the front. When there is no
 * other game, something else holds the lock's file, and the player has to know.
 */
async function leaveToOther(): Promise<void> {
  if (await isAnswered(pipeOf(USER_DATA))) {
    await leave(app, 0);
    return;
  }
  fail(
    "Oche can't start",
    `Another program is using a file in the folder where Oche keeps its saves and settings:\n\n${USER_DATA}\n\nIt may be a backup or a virus scanner. Wait a moment, then start Oche again.`,
  );
}

const GO_ON = "Start Oche again to go on from your last save.";

/** Tells the player why the game can't go on, and ends it once they have read it. */
function fail(title: string, message: string): void {
  dialog.showErrorBox(title, message);
  void leave(app, 1);
}

/** Serves the game's files, and shuts the page off from the network and the device. */
async function guardSession(): Promise<void> {
  const { defaultSession } = session;
  defaultSession.protocol.handle(GAME_SCHEME, async (request) => {
    const path = gameFilePath(GAME_DIR, request.url);
    if (path === null) return new Response(null, { status: 404 });
    try {
      const data = new Uint8Array(await readFile(path));
      return new Response(data, { headers: gameFileHeaders(path, data) });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
  defaultSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !isAllowedRequest(details.url) });
  });
  // Whatever gets past the filter, such as WebRTC over TCP, is sent to a proxy that doesn't exist.
  await defaultSession.setProxy({
    mode: "fixed_servers",
    proxyRules: "http://nowhere.invalid:1",
    proxyBypassRules: "<-loopback>",
  });
  // The seed's Copy button writes text to the clipboard, and a flick holds the pointer. The game needs
  // nothing else.
  const allowed = (permission: string): boolean =>
    permission === "clipboard-sanitized-write" || permission === "pointerLock";
  defaultSession.setPermissionCheckHandler((_contents, permission) => allowed(permission));
  defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(allowed(permission)),
  );
}

/** Connects to Steam, unless there is no app ID, as for now (`steam/config.ts`). */
function openSteam(): Promise<SteamBridge> {
  const log = (message: string): void => console.warn(`oche: Steam: ${message}`);
  return startSteam({
    appId: steamAppId(process.env, app.isPackaged),
    open: (appId) =>
      createSteamClient(
        utilityProcess.fork(STEAM_WORKER, [STEAM_LIBRARY, String(appId)], {
          serviceName: "Oche Steam",
        }),
        log,
      ),
    saves,
    states: createFileStore({ dir: join(USER_DATA, "steam"), extension: ".json" }),
    session: randomBytes(6).toString("hex"),
    log,
  });
}

function openGame({ options: display, unread }: StoredDisplay, steam: SteamBridge): void {
  const primary = screen.getPrimaryDisplay();
  const windowed = currentResolution({ ...display, mode: "windowed" }, primary);
  const window = new BrowserWindow({
    ...contentSize(windowed, primary),
    useContentSize: true,
    fullscreen: display.mode === "fullscreen",
    maximizable: false,
    show: false,
    title: windowTitle(app.getVersion()),
    backgroundColor: "#0d0907",
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      spellcheck: false,
    },
  });
  window.once("ready-to-show", () => window.show());
  // The page's own title doesn't know the version.
  window.on("page-title-updated", (event) => event.preventDefault());
  // The size comes from the options, so the resolution on show is the real one. `resizable: false`
  // would say the same, but on Windows it makes the content a few pixels too large.
  window.on("will-resize", (event) => event.preventDefault());
  app.on("second-instance", () => {
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  const controller = createDisplayController({
    window,
    screen: () => screen.getDisplayMatching(window.getBounds()),
    storage: settings,
    initial: display,
    unread,
    onChange: (state) => window.webContents.send(CHANNELS.displayChanged, state),
  });

  // Windows can report a move or a new size many times over. It is settled once they stop.
  let settling: NodeJS.Timeout | undefined;
  const refresh = (): void => {
    clearTimeout(settling);
    settling = setTimeout(controller.refresh, 150);
  };
  for (const event of ["move", "moved", "resize", "resized", "restore"] as const) {
    // One signature fits them all, but the types list them one by one.
    window.on(event as "resize", refresh);
  }
  screen.on("display-metrics-changed", refresh);
  screen.on("display-added", refresh);
  screen.on("display-removed", refresh);
  window.on("close", controller.close);
  // From here on the page saves for the last time, and the game ends. Nothing is synced now.
  window.on("close", steam.close);
  app.on("before-quit", steam.close);
  window.on("closed", () => {
    clearTimeout(settling);
    screen.removeAllListeners();
  });

  /** Ends a game that can't go on. */
  const stop = (message: string): void => {
    window.hide();
    steam.close();
    fail("Oche has stopped", message);
  };

  // Without its page the window shows nothing and holds the lock, so the game couldn't even be
  // started again. The page goes on from the last save, so it can just start over.
  const mayStartOver = createCrashes();
  window.webContents.on("render-process-gone", (_event, { reason }) => {
    if (reason === "clean-exit") return;
    // Not from inside the event: Electron is still taking the old page down.
    setImmediate(() => {
      if (window.isDestroyed()) return;
      if (mayStartOver()) {
        window.webContents.reload();
        return;
      }
      stop(`The game crashed twice, so it closes now. ${GO_ON}\n\nReason: ${reason}`);
    });
  });

  const storeFor = (area: unknown): TextStorage => {
    if (area === "saves") return steam.saves;
    if (area === "settings") return settings;
    throw new Error("there is no such folder");
  };
  answer(CHANNELS.storageRead, (area, name, haste) =>
    storeFor(area).read(text(name), hasteOf(haste)),
  );
  answer(CHANNELS.storageWrite, (area, name, content, haste) => {
    storeFor(area).write(text(name), text(content), hasteOf(haste));
    if (area === "saves") steam.saved(text(name));
  });
  answer(CHANNELS.displayGet, () => controller.state());
  answer(CHANNELS.displaySet, (patch) => controller.set(patch));
  ipcMain.on(CHANNELS.quit, (event) => {
    if (fromGame(event)) window.close();
  });
  ipcMain.on(CHANNELS.pictureGone, (event) => {
    if (!fromGame(event)) return;
    stop(`The graphics driver crashed and didn't recover, so the game closes now. ${GO_ON}`);
  });

  void window.loadURL(`${GAME_ORIGIN}/`);
}

/** Answers a message the page waits for. An error reaches the page as one. */
function answer(channel: string, handle: (...args: readonly unknown[]) => unknown): void {
  ipcMain.on(channel, (event, ...args: readonly unknown[]) => {
    const reply = (): Reply<unknown> => {
      if (!fromGame(event)) return { ok: false, message: "only the game may ask" };
      try {
        return { ok: true, value: handle(...args) };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    };
    event.returnValue = reply();
  });
}

/** Whether a message comes from the game's own page, not from a frame inside it. */
function fromGame(event: IpcMainEvent): boolean {
  const frame = event.senderFrame;
  return frame !== null && frame.parent === null && isGameUrl(frame.url);
}

function hasteOf(value: unknown): Haste | undefined {
  if (value === "quick") return value;
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("expected text");
  return value;
}
