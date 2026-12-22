import { createHash } from "node:crypto";
import { connect, createServer, type Server } from "node:net";
import { resolve } from "node:path";

/**
 * Whether another game is running on the same user data folder.
 *
 * Electron's single-instance lock is a file, and it fails the same way for a second game as for a
 * file that another program holds, such as a backup. Only the first may end this start without a
 * word. So a running game also answers on a named pipe, which goes away with its process however
 * that ends, and a start that doesn't get the lock knocks there.
 */
export function pipeOf(userData: string): string {
  // Windows doesn't tell upper from lower case in paths.
  const id = createHash("sha256").update(resolve(userData).toLowerCase()).digest("hex");
  return `\\\\.\\pipe\\oche-${id.slice(0, 32)}`;
}

/** Answers on `pipe` until the server is closed. It takes and sends nothing. */
export function answerOn(pipe: string): Server {
  const server = createServer((socket) => {
    socket.on("error", () => {});
    socket.end();
  });
  // Without the pipe, a second start says that the folder is in use, which is true too.
  server.on("error", (error) => console.warn("oche: no pipe for a second start:", error));
  return server.listen(pipe);
}

/** How often a start knocks, and the pause between, in milliseconds. */
const KNOCKS = 10;
const KNOCK_PAUSE_MS = 100;

/**
 * Whether a game answers on `pipe`. It asks for about a second, for a game that has only just
 * taken the lock and doesn't answer yet.
 */
export async function isAnswered(pipe: string): Promise<boolean> {
  for (let knock = 0; knock < KNOCKS; knock++) {
    if (knock > 0) await new Promise((next) => setTimeout(next, KNOCK_PAUSE_MS));
    const answered = await new Promise<boolean>((done) => {
      const socket = connect(pipe);
      socket.once("connect", () => {
        socket.destroy();
        done(true);
      });
      // A busy pipe is one somebody answers on.
      socket.once("error", (error: NodeJS.ErrnoException) => done(error.code === "EBUSY"));
    });
    if (answered) return true;
  }
  return false;
}
