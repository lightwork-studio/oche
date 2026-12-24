import { fileURLToPath } from "node:url";

/** The texts and the capsules, which are committed. */
export const DOCS_DIR = fileURLToPath(new URL("../../docs/store/", import.meta.url));
/** Where the rest of the store kit goes. Git ignores it. */
export const STORE_DIR = fileURLToPath(new URL("../../test-results/store/", import.meta.url));
/** The trailer's shots, one silent film each, before they are joined. */
export const CLIPS_DIR = `${STORE_DIR}trailer-shots/`;
