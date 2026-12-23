/**
 * All the game asks of Steam. `steamworks.ts` answers with the real library, and tests with a fake
 * (`electron/testing/fake-steam.ts`). Nothing of it reaches the page.
 */
export interface SteamClient {
  /** The signed-in account's ID. */
  account(): string;
  /** Whether the account may play the game. */
  owned(): boolean;
  readonly achievements: {
    /** Whether the player has it on Steam. False too while Steam can't say. */
    has(name: string): boolean;
    /** Gives it to the player. Says whether Steam took it: not before it has loaded their stats. */
    unlock(name: string): boolean;
  };
  readonly cloud: SteamCloud;
}

/**
 * The player's files in Steam Cloud. Steam keeps a copy on this PC, and brings it up to date before
 * it starts the game and after the game has ended. Reading and writing use that copy.
 */
export interface SteamCloud {
  /** Whether the player has Steam Cloud switched on, for their account and for the game. */
  enabled(): boolean;
  /** The file's text, or null when there is none. Throws when it can't be read. */
  read(name: string): string | null;
  /** Replaces the file. Throws when Steam doesn't take it. */
  write(name: string, text: string): void;
}
