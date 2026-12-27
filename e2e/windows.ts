/** The windows every screen has to have room for its writing in, from a tall one to a very wide one. */
export const WINDOWS = [
  [800, 600],
  [1024, 768],
  [1080, 720],
  [1280, 720],
  [1280, 800],
  [1920, 1080],
  [2560, 1080],
  [3440, 1440],
  [1280, 1024],
  [1000, 900],
  [900, 900],
  [768, 1024],
  [600, 900],
  [600, 901],
  [600, 1000],
  // Between a ratio of 749/1000 and 3/4.
  [768, 1025],
  [768, 1366],
] as const;

/** More of the nearly square ones, where a card and what stands beside it have the least room. */
export const SQUARE_WINDOWS = [
  [800, 800],
  [860, 900],
  [940, 900],
  [956, 900],
  [562, 520],
  [1080, 900],
  [1080, 1080],
  [1200, 1200],
] as const;
