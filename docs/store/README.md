# Store kit

What the Steam page needs: the pictures, the trailer and the texts. All of it is made from the game by
scripts that run again after a change. Nothing comes from elsewhere, so nothing here needs a row in
[`docs/assets.md`](../assets.md).

| What                     | Made by                                       | Goes to                                                             |
| ------------------------ | --------------------------------------------- | ------------------------------------------------------------------- |
| The capsules             | `pnpm store:shots`                            | `docs/store/capsules/` (committed, 1.8 MB in all)                   |
| The other library assets | `pnpm store:shots`                            | `test-results/store/capsules/`                                      |
| The screenshots          | `pnpm store:shots`                            | `test-results/store/screenshots/`                                   |
| The trailer              | `pnpm store:trailer`                          | `test-results/store/trailer.mp4`, and `trailer-silent.mp4`          |
| The texts                | written in [`description.md`](description.md) | `test-results/store/description.md`, with the game's name filled in |

`test-results/` is ignored by git. The trailer's shots are listed in [`trailer.md`](trailer.md).

## A new name

**"Oche" is a working title.** What a player reads in the game, and every picture and text here, takes it from
`GAME_NAME` in `src/ui/game-name.ts`. A new name means changing that line, running both scripts again and
looking at every capsule: a longer word gets smaller, because it keeps its width. A test finds the name written
out anywhere else in `src/ui` and `index.html`. These can't take it from there, or shouldn't:

- **The page while it loads** (`index.html`), which shows the name before any script is there. A test fails
  until it is the same.
- **The desktop build** (`electron/`): the program and its ZIP (`package.ts`), the window's title (`version.ts`),
  the messages when it can't start or has stopped and the save folder (`main.ts`), and the icon's own title
  (`icon.svg`). They are plain Node.js, apart from the page. **Renaming the save folder leaves the players' saves
  behind**, so do that before the first release or move the old folder.
- **The identifiers**: the package's name, the app ID `studio.lightwork.oche` and the page's address
  `oche://game/`.
- **The typefaces** `Oche Sign`, `Oche Chalk` and `Oche UI`, which only the code sees.
- **The tools and the documentation**: the balance simulator's help and report, the scenarios' tests, and the
  `README.md` and `docs/`.

## Running it

- Both scripts build the game's test build and play it in a headless browser with a software GPU, two pages
  at a time. No window opens and no sound plays. On a desktop PC the pictures take half a minute and the
  trailer about four.
- The game's clock stands still while a picture is taken, so two runs on one PC give the same files, byte for byte.
- `OCHE_E2E_PORT_BASE=17000` moves the server when port 5181 is taken.
- **The trailer needs [ffmpeg](https://ffmpeg.org/) with libx264.** It isn't part of this repository and
  no script downloads it. Install it and put it on the `PATH`, or name it in `OCHE_FFMPEG`.
- `STORE_FPS=60 pnpm store:trailer` films at 60 frames a second, which takes twice as long.
- `pnpm store:trailer --no-deps` joins the shots that are already filmed. Use it when only the sound or the
  fades changed.

**Everything shown of the game is a player's to see.** Most shots at the oche come from saves of whole runs (the
scenario `store-run`): `pnpm store:runs` has the balance simulator's best bot play runs until it finds each moment in
`src/scenarios/store/moments.ts`, and keeps the saves in `runs.json`. The game goes on from there, so the leg, the
opponent, the gold, the upgrades and the hazards are what the run has. The others, a boss's leg and a twist's, use
scenarios that put a run at that leg and play it on. `runs.test.ts` checks that every
screenshot and every shot of the trailer is a scene of a run whose save the game takes, on the terms of its
night (spare legs too), or a menu before one, and that each save still leads to its moment. When it fails after a
change to the rules, run `pnpm store:runs` again (three minutes), then look at the pictures and the trailer.

The code is in `e2e/store/` (the scripts) and `src/scenarios/store/` (the pictures, the lists and the scenes
`store-art` and `store-run`). `pictures.ts` has the capsules, `screenshots.ts` the screenshots and `trailer.ts` the shots.

## What Steam asks for

Read in Valve's public Steamworks documentation on 24 December 2026. Check it again before uploading.

### Store page

From [Store Graphical Assets](https://partner.steamgames.com/doc/store/assets/standard).

| Asset            | Size                                | Needed           | Ours                   |
| ---------------- | ----------------------------------- | ---------------- | ---------------------- |
| Header capsule   | 920×430                             | yes              | `header-capsule.png`   |
| Small capsule    | 462×174                             | yes              | `small-capsule.png`    |
| Main capsule     | 1232×706                            | yes              | `main-capsule.png`     |
| Vertical capsule | 748×896                             | yes              | `vertical-capsule.png` |
| Screenshots      | 1920×1080 or more, 16:9, at least 5 | yes              | ten, listed below      |
| Page background  | 1438×810                            | no               | `page-background.png`  |
| Bundle header    | 707×232                             | for bundles only | none                   |

Steam makes 184×69 and 120×45 from the small capsule, so the name has to fill it and stay readable there.

### Library

From [Library Assets](https://partner.steamgames.com/doc/store/assets/libraryassets) and
[Community Assets](https://partner.steamgames.com/doc/store/assets/community).

| Asset           | Size                                   | Needed | Ours                  |
| --------------- | -------------------------------------- | ------ | --------------------- |
| Library capsule | 600×900                                | yes    | `library-capsule.png` |
| Library header  | 920×430                                | yes    | `library-header.png`  |
| Library hero    | 3840×1240, PNG                         | yes    | `library-hero.png`    |
| Library logo    | 1280 wide or 720 tall, see-through PNG | yes    | `library-logo.png`    |
| Shortcut icon   | 256×256, ICO or PNG                    | yes    | `shortcut-icon.png`   |
| App icon        | 184×184, JPG                           | yes    | `app-icon.jpg`        |

The hero has no words on it, and what matters in it stays in the middle 860×380. Steam lays the logo over it.
The icons are drawn from the game's own, `electron/icon.svg`.

### Rules for the pictures

From [Graphical Asset Rules](https://partner.steamgames.com/doc/store/assets/rules) and
[Store Graphical Assets](https://partner.steamgames.com/doc/store/assets/standard).

- A capsule shows artwork, the game's name and an official subtitle, and nothing else: no review scores, no
  awards, no discounts or other marketing, no other product.
- The artwork on every capsule has to be fit for PG-13, a rating for ages 13 and up. Ours show raised glasses of
  beer in a pub crowd. The rules don't name alcohol, but Valve decides when it reviews the page.
- Screenshots show the game as it is played: no concept art, no rendered scenes, no added text.
- At least four screenshots should be marked "suitable for all ages" in Steamworks, or they may not show on the
  front page. Valve names gore, violence and suggestive themes as what they can't have. Ours have none of it. If
  in doubt about the beer, mark `03`, `07`, `08` and `09`, which have no glass in them.

### Trailer

From [Trailers](https://partner.steamgames.com/doc/store/trailer): up to 1920×1080, 16:9, 30 or 60 frames a
second (or 29.97 and 59.94), 5,000 Kbps or more, H.264 and AAC in an `.mp4`, `.mov` or `.wmv`. The game
itself comes first, with its HUD, since many people give a trailer less than ten seconds and watch it
without sound.

### Gamepad

The texts say "Playable with a gamepad", and no more. In Steamworks, "full controller support" is a claim of its
own. What it asks for is in
[Steam Input](https://partner.steamgames.com/doc/features/steam_controller/getting_started_for_devs):

| Full support asks for                                                      | The game                                                                                    |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Prompts with the symbols of the player's own controller                    | Has the names for Xbox, PlayStation and Nintendo pads as text, not Valve's pictures         |
| The player's controls as actions in Steam's configurator, over Steam Input | Missing: it reads the pad through the browser, and has its own screen to change the buttons |
| An official configuration published for each kind of controller            | Missing                                                                                     |
| A text-entry screen that opens by itself where the game wants a keyboard   | Missing: the field for a run's seed needs a keyboard. A run starts without it               |
| Mouse, keyboard and gamepad at the same time                               | Has it                                                                                      |
| No launcher that needs a mouse or a keyboard                               | Has none                                                                                    |

## The capsules

The picture is the League Final from the middle of its crowd: arms and glasses up in front of the lit board. It
shows the game's own hall, people and lettering. It was chosen over two other drafts of the main capsule:

- **The throw** (`draft-throw`): a dart just before the board, from behind. It says darts at once, but nothing
  about the pub, the people or the run.
- **The regulars** (`draft-regulars`): the whole cast side by side. It has the most humour, but its faces are
  dots at the small capsule's size.

`pnpm store:shots` still draws both, into `test-results/store/drafts/`.

## The screenshots

In the order they go up in. Steam shows the first few under the trailer, so the game itself is at the front.

| File                     | Shows                                                                    |
| ------------------------ | ------------------------------------------------------------------------ |
| `01-final-180.png`       | A 180 at the League Final                                                |
| `02-throw.png`           | The throw, in the Back Room                                              |
| `03-shop.png`            | The shop between legs                                                    |
| `04-one-dart-to-win.png` | One dart from winning, at the Ski Lodge                                  |
| `05-boss.png`            | A boss at the Harbour Bar, whose house rule shuts a quarter of the board |
| `06-hazard.png`          | A hazard: smoke over half the board                                      |
| `07-opponents.png`       | The choice between two opponents                                         |
| `08-twist.png`           | A rule twist: Closing Time, with nine seconds a visit                    |
| `09-nights.png`          | The nights and the starting styles                                       |
| `10-record-book.png`     | The record book, at the achievements                                     |

Valve asks for menus only where they are a part of the game worth showing. The shop, the opponents and the
nights are choices of the run. The record book is the weakest of the ten, and the one to leave out first.
