import { buffersIn, createWorkshop } from "./jobs";
import type { MakerReply, MakerRequest } from "./maker";

/** The audio worker: it makes every sound off the main thread, so none can hold up a frame. */

/** The part of a dedicated worker's global scope this uses. */
interface Scope {
  onmessage: ((event: MessageEvent<MakerRequest>) => void) | null;
  postMessage(message: MakerReply, transfer: Transferable[]): void;
}

const scope = globalThis as unknown as Scope;
const work = createWorkshop();

scope.onmessage = ({ data: { id, job } }) => {
  try {
    const made = work(job);
    scope.postMessage({ id, made }, buffersIn(made));
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
  }
};
