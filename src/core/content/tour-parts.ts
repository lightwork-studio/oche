/**
 * The portrait parts the people of a career's tour brought along, by name: short hair of every kind, shirts
 * to play in, and what the years do to a face. `cast.ts` has them among its own (`Look`), so anybody can
 * wear them, and `ui/portrait-tour.ts` draws them.
 */
export type TourHead = "jaw" | "heart";
export type TourHair =
  | "buzz"
  | "parted"
  | "fringe"
  | "spikes"
  | "fade"
  | "afro"
  | "mullet"
  | "wavy"
  | "topknot"
  | "receding"
  | "ponytail"
  | "pixie"
  | "long"
  | "shoulder";
export type TourEyes = "bright" | "tired" | "open";
export type TourNose = "snub" | "straight" | "dainty";
export type TourMouth = "calm" | "laugh" | "lips" | "dimples" | "chuckle";
export type TourBrows = "arched";
export type TourBeard = "stubble" | "goatee" | "strap" | "pencil";
export type TourGlasses = "square" | "thin";
export type TourOutfit = "polo" | "sash" | "yoke" | "halves" | "pinstripe" | "chevrons" | "panels";

/** The lines in a face: from the forties on, and from the late fifties on. */
export type Lines = "few" | "many";
/** The small things. */
export type Mark = "freckles" | "earring" | "mole" | "lashes";
