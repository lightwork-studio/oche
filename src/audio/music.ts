import type { VenueId } from "../render/venue";
import { addRoom, mixInto, type Samples, type Sound, samples, scale, softenEnds } from "./dsp";
import { holds, playNote } from "./instruments";
import { arrangePart, type Layer, partSeconds, TUNES } from "./score";

/**
 * Plays the written music (`score.ts`) into sound, one part at a time.
 *
 * A part comes out longer than the music it holds: every note rings out to its end in its own
 * part, room and all. The next part starts `seconds` after this one, over its ringing. So no
 * waveform is ever cut where two parts meet, or where the tune comes round, and there is nothing
 * there to click.
 */
export interface MusicPart {
  readonly venue: VenueId;
  readonly index: number;
  /** Seconds until the next part starts. The sound goes on for `TAIL_S` after that. */
  readonly seconds: number;
  /** The bass and the chords, and the tune with its drums, in stereo. */
  readonly layers: Readonly<Record<Layer, Sound>>;
}

/** The music's sample rate. Its highs stop well under half of it. */
export const MUSIC_RATE = 32_000;
/** How long a part rings on after its last beat, in seconds. */
export const TAIL_S = 3;

export interface Musician {
  part(venue: VenueId, index: number): MusicPart;
}

/** A band that remembers the notes it has played at the current venue, since they come back. */
export function createMusician(rate: number = MUSIC_RATE): Musician {
  let at: VenueId | null = null;
  let played = new Map<string, Samples>();
  return {
    part(venue, index) {
      if (venue !== at) {
        at = venue;
        played = new Map();
      }
      const tune = TUNES[venue];
      const seconds = partSeconds(venue);
      const stereo = (): [Samples, Samples] => [
        samples(seconds + TAIL_S, rate),
        samples(seconds + TAIL_S, rate),
      ];
      const layers = { base: stereo(), full: stereo() };
      for (const note of arrangePart(venue, index)) {
        const held = holds(note.instrument) ? note.seconds.toFixed(2) : "";
        const key = `${note.instrument}/${note.midi}/${held}`;
        let sound = played.get(key);
        if (sound === undefined) {
          sound = playNote(note.instrument, note.midi, note.seconds, rate);
          played.set(key, sound);
        }
        const start = Math.round(note.at * rate);
        const turn = ((note.pan + 1) * Math.PI) / 4;
        const [left, right] = layers[note.layer];
        mixInto(left, sound, start, note.gain * Math.cos(turn));
        mixInto(right, sound, start, note.gain * Math.sin(turn));
      }
      for (const [left, right] of Object.values(layers)) {
        addRoom(left, right, rate, tune.room);
        scale([left, right], tune.gain);
        for (const channel of [left, right]) softenEnds(channel, rate, 0.25);
      }
      return {
        venue,
        index,
        seconds,
        layers: {
          base: { rate, channels: layers.base },
          full: { rate, channels: layers.full },
        },
      };
    },
  };
}
