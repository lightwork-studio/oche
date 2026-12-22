import type { Rng } from "../core/rng";
import type { VenueId } from "../render/venue";
import { HABITS, type Habit, nextBit } from "./chatter";
import type { BitId } from "./crowd";
import type { Sound } from "./dsp";
import { type Bed, bedBuffers, type Engine, toBuffer } from "./engine";
import type { SoundMaker } from "./maker";

/**
 * Keeps a venue's crowd going: its loops, and over them the laughs, the glasses and the timbers,
 * each at a time of its own (`chatter.ts`). Nothing polls: a sound that has rung out has the next
 * one of its kind started, for as long as the player is at the venue.
 */
export interface CrowdPlayer {
  /** Brings in `venue`'s crowd, fading from another venue's. The same venue's goes on. */
  play(venue: VenueId): void;
  stop(): void;
  /** The venue whose crowd is on, or null. */
  readonly venue: VenueId | null;
}

/** The least time to start a sound ahead of when it is heard, in seconds. */
const LEAD_S = 0.05;

interface Playing {
  readonly venue: VenueId;
  bed: Bed | null;
}

export function createCrowdPlayer(
  engine: Engine,
  maker: SoundMaker,
  /** A one-off sound, once it is made. */
  bitOf: (id: BitId) => Promise<Sound | null> | undefined,
  rng: Rng,
): CrowdPlayer {
  const { ctx } = engine;
  let playing: Playing | null = null;
  const buffers = new Map<BitId, AudioBuffer>();

  const start = async (p: Playing): Promise<void> => {
    const loops = await maker.make({ kind: "bed", venue: p.venue });
    if (loops === null || p !== playing) return;
    const made = await bedBuffers(ctx, loops);
    if (p !== playing) return;
    p.bed = engine.bed(made, ctx.currentTime);
    for (const habit of HABITS[p.venue]) {
      for (const id of habit.takes) {
        if (buffers.has(id)) continue;
        const sound = (await bitOf(id)) ?? null;
        if (sound !== null) buffers.set(id, await toBuffer(ctx, sound));
      }
      if (p !== playing) return;
      // Only what could be made: one take that failed doesn't silence the others.
      const takes = habit.takes.filter((id) => buffers.has(id));
      if (takes.length > 0) follow(p, p.bed, { ...habit, takes }, ctx.currentTime, null);
    }
  };

  /** Starts a habit's next sound, after the one that started at `last`. */
  const follow = (p: Playing, bed: Bed, habit: Habit, last: number, before: BitId | null): void => {
    if (p !== playing) return;
    const bit = nextBit(habit, rng, before);
    const buffer = buffers.get(bit.id);
    if (buffer === undefined) return;
    const at = Math.max(last + bit.wait, ctx.currentTime + LEAD_S);
    bed.bit(habit.layer, buffer, bit, at, () => {
      try {
        follow(p, bed, habit, at, bit.id);
      } catch {
        // A context the browser closed: the next one has its own crowd.
      }
    });
  };

  const stop = (): void => {
    const was = playing;
    playing = null;
    was?.bed?.stop(ctx.currentTime);
  };

  return {
    play(venue) {
      if (playing?.venue === venue) return;
      stop();
      playing = { venue, bed: null };
      void start(playing).catch(() => {});
    },
    stop,
    get venue() {
      return playing?.bed ? playing.venue : null;
    },
  };
}
