/**
 * The career's own save slot: the files `career`, `career.backup` and so on. Nothing that reads or writes them
 * touches the run's, the daily run's or the profile's files. It is on its own, as the title needs it before
 * the rest of the career is loaded.
 */
export const CAREER_SLOT = "career";
