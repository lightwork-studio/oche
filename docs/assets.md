# Third-party assets

Every file under `assets/` or `public/` that we didn't make ourselves needs a row here before it
merges, and so does every other third-party file the build ships, such as the fonts in
`src/ui/fonts/`. Use only assets whose license allows commercial use in a closed-source game
without per-copy fees: CC0, CC-BY (credit them in-game) or a purchased license we hold. Fonts may
also be under the SIL Open Font License 1.1, which allows bundling them in a game we sell as long
as we ship its license with it and don't sell the font on its own. The licenses are the `OFL-*.txt`
files in `public/licenses/fonts/`, which every build copies to `licenses/fonts/` beside the game.
Before adding an OFL font, check the copyright line at the top of its license for a Reserved Font
Name. A subset or a converted file (such as a woff2 made from a TTF) counts as a modified version,
so never ship one under a reserved name without the copyright holder's written permission. Check it
again when you change a font's version, since a name can be reserved in one release and not in
another: Signika releases from before April 2020 reserve the name "Signika", and the 2.003 we ship
doesn't.

Record where each asset came from, so its license can be checked again later.

| Path                                               | Source (URL)                                                                                                                                                               | Author                                     | License                                                   | Credit needed                             |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------- | ----------------------------------------- |
| `src/ui/fonts/bevan-latin-400-normal.woff2`        | Bevan, Latin subset as packaged by Fontsource 5.3.1 (`@fontsource/bevan`); upstream https://github.com/google/fonts/tree/main/ofl/bevan                                    | Vernon Adams (The Bevan Project Authors)   | SIL OFL 1.1 (`public/licenses/fonts/OFL-bevan.txt`)       | No (the license file ships with the font) |
| `src/ui/fonts/caveat-brush-latin-400-normal.woff2` | Caveat Brush, Latin subset as packaged by Fontsource 5.3.1 (`@fontsource/caveat-brush`); upstream https://github.com/google/fonts/tree/main/ofl/caveatbrush                | Impallari Type (© 2015 Google Inc.)        | SIL OFL 1.1 (`public/licenses/fonts/OFL-caveatbrush.txt`) | No (the license file ships with the font) |
| `src/ui/fonts/signika-latin-500-normal.woff2`      | Signika Medium, font version 2.003, Latin subset as packaged by Fontsource 5.3.1 (`@fontsource/signika`); upstream https://github.com/google/fonts/tree/main/ofl/signika   | Anna Giedryś (The Signika Project Authors) | SIL OFL 1.1 (`public/licenses/fonts/OFL-signika.txt`)     | No (the license file ships with the font) |
| `src/ui/fonts/signika-latin-600-normal.woff2`      | Signika SemiBold, font version 2.003, Latin subset as packaged by Fontsource 5.3.1 (`@fontsource/signika`); upstream https://github.com/google/fonts/tree/main/ofl/signika | Anna Giedryś (The Signika Project Authors) | SIL OFL 1.1 (`public/licenses/fonts/OFL-signika.txt`)     | No (the license file ships with the font) |
| `src/ui/fonts/signika-latin-700-normal.woff2`      | Signika Bold, font version 2.003, Latin subset as packaged by Fontsource 5.3.1 (`@fontsource/signika`); upstream https://github.com/google/fonts/tree/main/ofl/signika     | Anna Giedryś (The Signika Project Authors) | SIL OFL 1.1 (`public/licenses/fonts/OFL-signika.txt`)     | No (the license file ships with the font) |

## Steam's library

The Windows package ships two files of the npm package `steamworks.js` 0.4.0, in
`resources/steam/`. They come with `pnpm install` and aren't in this repository.

| File                               | Source (URL)                                                                      | Author                       | License                                                                                      | Credit needed                         |
| ---------------------------------- | --------------------------------------------------------------------------------- | ---------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------- |
| `steamworksjs.win32-x64-msvc.node` | https://github.com/ceifa/steamworks.js                                            | Gabriel Francisco Dos Santos | MIT, with Rust libraries built in under MIT, ISC and BSL 1.0                                 | No (the licenses ship in `licenses/`) |
| `steam_api64.dll`                  | Steamworks SDK, https://partner.steamgames.com/documentation/sdk_access_agreement | Valve                        | Steamworks SDK Access Agreement, which allows shipping its redistributable files with a game | No                                    |

The library is built from Rust, with other Rust libraries in it.
`electron/licenses/steamworks.js-rust.txt` has the license of each, and ships as
`licenses/steamworks.js-rust.txt`. The list is what `cargo tree` gives for the package's own `Cargo.lock`
at 0.4.0, without what only runs while it builds, plus Rust 1.80.0's standard library, which the file
names as its compiler. The texts are from the published crates, and where a crate leaves its out, from
its repository. A new version of the package needs a new list.

## Sound we made ourselves

The game ships no audio files and uses no recordings, samples or loops from anyone. Our own code
synthesizes all of its sound from sine waves, noise and simple string and resonance models while
the game runs, so none of it needs a license or a credit. The tunes are our own, written for this
game. A sound file from elsewhere, CC0 or not, still needs a row in the table above.

| What                                                                                                                                                                                                              | Made in                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| The effects: the throw, a thud for each ring and for each thing a miss hits, bust, checkout, 180, a beaten boss, gold, the shop, something earned, buttons, the visit timer, the breath, each hazard, a power dip | `src/audio/effects.ts`                                                 |
| The venues' own hazards: the jukebox's coin, needle and record, a match and a drag, the wave and the groaning timbers, ticking ice, wind over a ridge, the stage lamp's switch and hum                            | `src/audio/effects.ts`                                                 |
| The music: a tune each for The Back Room, the Harbour Bar, the Ski Lodge and the League Final                                                                                                                     | `src/audio/score.ts`, `src/audio/instruments.ts`, `src/audio/music.ts` |
| The crowd: each venue's murmur, its laughs, glasses and creaks, and its cheers, applause and groans                                                                                                               | `src/audio/crowd.ts`                                                   |
