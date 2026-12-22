import type { VenueId } from "../render/venue";
import {
  type BitId,
  type CrowdBed,
  type ReactionId,
  renderBed,
  renderBit,
  renderReaction,
} from "./crowd";
import type { Samples, Sound } from "./dsp";
import { type EffectId, renderEffect } from "./effects";
import { createMusician, type MusicPart } from "./music";

/** A piece of sound to make, and what comes back for each kind. */
export type Job =
  | { readonly kind: "effect"; readonly id: EffectId }
  | { readonly kind: "reaction"; readonly id: ReactionId }
  | { readonly kind: "bit"; readonly id: BitId }
  | { readonly kind: "bed"; readonly venue: VenueId }
  | { readonly kind: "music"; readonly venue: VenueId; readonly index: number };

interface Results {
  readonly effect: Sound;
  readonly reaction: Sound;
  readonly bit: Sound;
  readonly bed: CrowdBed;
  readonly music: MusicPart;
}

export type Made<K extends Job["kind"] = Job["kind"]> = Results[K];

/** Does jobs one after another. It keeps the notes of the last venue's music between them. */
export function createWorkshop(): (job: Job) => Made {
  const musician = createMusician();
  return (job) => {
    switch (job.kind) {
      case "effect":
        return renderEffect(job.id);
      case "reaction":
        return renderReaction(job.id);
      case "bit":
        return renderBit(job.id);
      case "bed":
        return renderBed(job.venue);
      case "music":
        return musician.part(job.venue, job.index);
    }
  };
}

/** The sounds in what a job made. */
export function soundsIn(made: Made): Sound[] {
  if ("channels" in made) return [made];
  return Object.values("layers" in made ? made.layers : made);
}

/** What a worker message can hand over instead of copying. */
export function buffersIn(made: Made): ArrayBuffer[] {
  return soundsIn(made).flatMap((s) => s.channels.map((c: Samples) => c.buffer));
}
