import type { VenueId } from "../render/venue";
import { type Deck, type Engine, partBuffers } from "./engine";
import type { SoundMaker } from "./maker";

/**
 * Keeps a venue's music going: it has the parts made ahead of time and starts each one on the
 * exact sample where the one before it ends.
 *
 * Up to `PARTS_AHEAD` parts are started ahead of the one playing, half a minute or more, so
 * neither a busy page nor a busy worker leaves a gap: once a part is started, the audio thread
 * plays it by itself. Nothing polls. A part that has rung out asks for the next one. If the parts
 * ever do run out, the music comes back with the next part as soon as it is made.
 */
export interface MusicPlayer {
  /** Plays `venue`'s music, fading from another venue's. The same venue plays on. */
  play(venue: VenueId): void;
  stop(): void;
  readonly status: MusicStatus | null;
}

export interface MusicStatus {
  readonly venue: VenueId;
  /** When each part started so far begins, in the context's seconds, and how long it lasts. */
  readonly parts: readonly { readonly at: number; readonly seconds: number }[];
}

/** Parts started beyond the one playing. */
export const PARTS_AHEAD = 2;
/** The least time to start a part ahead of when it sounds, in seconds. */
const LEAD_S = 0.1;
/** The status keeps this many of the latest parts. */
const PARTS_KEPT = 8;

interface Playing {
  readonly venue: VenueId;
  readonly deck: Deck;
  /** The next part to ask for. */
  next: number;
  /** When it starts, or null before the first. */
  at: number | null;
  /** Parts started that haven't rung out. */
  started: number;
  asking: boolean;
  readonly parts: { at: number; seconds: number }[];
}

export function createMusicPlayer(engine: Engine, maker: SoundMaker): MusicPlayer {
  const { ctx } = engine;
  let playing: Playing | null = null;

  const fill = async (p: Playing): Promise<void> => {
    if (p !== playing || p.asking || p.started > PARTS_AHEAD) return;
    p.asking = true;
    const part = await maker.make({ kind: "music", venue: p.venue, index: p.next });
    if (part === null || p !== playing) return;
    const buffers = await partBuffers(ctx, part);
    if (p !== playing) return;
    const at = Math.max(p.at ?? 0, ctx.currentTime + LEAD_S);
    p.deck.play(buffers, at, () => {
      p.started--;
      void fill(p).catch(quiet);
    });
    p.at = at + part.seconds;
    p.next++;
    p.started++;
    p.asking = false;
    p.parts.push({ at, seconds: part.seconds });
    if (p.parts.length > PARTS_KEPT) p.parts.shift();
    await fill(p);
  };

  const stop = (): void => {
    playing?.deck.stop(ctx.currentTime);
    playing = null;
  };

  return {
    play(venue) {
      if (playing?.venue === venue) return;
      stop();
      const deck = engine.deck(ctx.currentTime);
      playing = { venue, deck, next: 0, at: null, started: 0, asking: false, parts: [] };
      void fill(playing).catch(quiet);
    },
    stop,
    get status() {
      return playing === null
        ? null
        : { venue: playing.venue, parts: playing.parts.map((p) => ({ ...p })) };
    },
  };
}

/** A context the browser closed can't play on. The next one starts its own music. */
function quiet(): void {}
