import { answerCall, type Call } from "./client";
import { createSteamworks } from "./steamworks";

/**
 * The process that talks to Steam, a utility process of the game's. Steam's library is native code
 * that answers when it likes: a call can wait for ever, or crash. Here that holds up nobody.
 *
 * `main.ts` starts it with the library's folder and the app ID.
 */
const [folder = "", appId = ""] = process.argv.slice(2);
const steam = createSteamworks(folder, Number(appId));

process.parentPort.on("message", ({ data }: { data: Call }) => {
  process.parentPort.postMessage(answerCall(steam, data));
});
