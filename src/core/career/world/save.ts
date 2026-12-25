import { WORLD_VERSION, type World } from "./types";

export type JsonValue =
  null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

/** The world as a small JSON value to be saved. */
export function packWorld(world: World): JsonValue {
  return JSON.parse(JSON.stringify(world)) as JsonValue;
}

/** A packed world. Null for anything damaged. For now it only looks at the version. */
export function readWorld(value: unknown): World | null {
  if (typeof value !== "object" || value === null) return null;
  return (value as World).version === WORLD_VERSION ? (value as World) : null;
}
