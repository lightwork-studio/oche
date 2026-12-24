# Contributing to Oche

Oche's source is public to read, but it is not open source (see [LICENSE.md](LICENSE.md)), and we don't
accept outside pull requests. Maintainers open a focused pull request for every change, against `main` or a
[feature branch](docs/review-and-merge.md#feature-branches), and describe what changes for players, what they
tested and how to undo it.

## Local setup

Use the Node.js version in `.node-version` and the pnpm version in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm check:static
```

- `pnpm dev` starts the game with hot reload.
- `pnpm play` builds it and opens the production build.
- `pnpm check:static` runs lint (Biome), types, tests (Vitest) and the build. Run it before every pull request,
  with the browser tests your change affects: `pnpm exec playwright test e2e/<name>.spec.ts`.
- `pnpm check` runs that, a 100-run smoke simulation (`pnpm sim:smoke`) and all browser tests (Playwright).
  That takes a computer's full power for a quarter of an hour, so it is left to CI, which runs the same. CI
  also builds and tests the Windows game (see [The desktop build](#the-desktop-build)).
- `pnpm e2e` runs only the browser tests, headless in Chromium.
- `pnpm shots` runs only the scenario checks, which write a screenshot of every scenario to
  `test-results/shots/`. `pnpm e2e` and `pnpm check` write them too.
- `pnpm format` applies the formatter and import order.
- `pnpm sim --runs 1000 --skill 1..5` plays whole runs headless with the balance bot and reports
  the win rate per leg, the gold curves and each upgrade's pick-to-win rate (`src/sim/`, options
  in `src/sim/args.ts`). Add `--probes 200` for the paired one-leg experiments in
  `src/sim/probes.ts`. A run that throws is printed with its seed and the command to replay it.
  It spreads the runs over worker threads (`--workers`); 1000 runs at each skill take about
  1.5 minutes on a 16-thread desktop and about 12 minutes on one thread.

## Browser tests and screenshots

The browser tests in `e2e/` run against a test build (`vite build --mode test`). Dev and test
builds expose a test hook, `window.__oche` (`src/testing/hook.ts`), that reads game state,
injects input and steps time. Test builds freeze time, so a page only moves when a test calls
`advance`. The production build leaves the hook out, and a test checks that.

A scenario is a named starting state, loaded with `?scenario=<name>&seed=<seed>`. To add one,
add an entry to `src/scenarios/registry.ts`. The browser tests then check that it renders the
same pixels on every load, and save that picture to `test-results/shots/`, at a fixed 1280×720
viewport, after the entry's `shotAtMs` of frozen time. Both `pnpm e2e` and `pnpm shots` write the
screenshots and empty that folder first. `pnpm shots` runs only the scenario checks.

The browser tests serve three builds on three ports, starting at 5181 by default. To run two
checks at the same time, for example in two worktrees, give each its own base with
`OCHE_E2E_PORT_BASE`:

```sh
OCHE_E2E_PORT_BASE=5281 pnpm check           # Git Bash
$env:OCHE_E2E_PORT_BASE = 5281; pnpm check   # PowerShell
```

## The desktop build

`electron/` holds the desktop shell. It shows the production web build in one sandboxed window. The
page reaches the shell only through the small bridge in `src/platform/desktop.ts`.

- `pnpm desktop` builds the game and opens it in Electron. It keeps its files in `Oche Dev`, apart
  from a player's.
- `pnpm desktop:zip` packages it for Windows into `dist-desktop/`: `win-unpacked/Oche.exe` to run,
  and the zip. The first run downloads Electron.
- `pnpm e2e:desktop` tests that package on Windows. It opens real windows, also in fullscreen, so
  leave the PC alone while it runs. It writes screenshots to `test-results/desktop-shots/`.

The packaged game keeps its files in `%APPDATA%\Oche`: runs in `saves/`, the options in
`settings/`, and Chromium's own files in `browser/`. Start it with `--user-data-dir=<folder>` to
use another folder. The window's title names the version and the commit it was built from.

## Continuous integration

Every pull request to `main` and every push to `main` runs the `check` job in `.github/workflows/ci.yml`. A
pull request to a [feature branch](docs/review-and-merge.md#feature-branches) doesn't.
Its `Windows build` job builds and tests the Windows zip every time. On `main` it also uploads the
zip to the run's artifacts, where it stays for three days and anyone signed in to GitHub can
download it. To get one for another branch, start the workflow by hand:
`gh workflow run ci.yml --ref <branch>`.

## Where changes belong

The layout follows [the plan](docs/plan.md#architecture).

- `src/core/` holds the game rules: board geometry, the throw model, the 501 match, the run,
  economy, effects and content data. Core code is pure TypeScript with no DOM or Three.js, and it
  takes all randomness from a seeded `Rng`, so a run replays exactly from its seed. Most tests
  live here.
- `src/sim/` holds the headless bot player and balance tooling.
- `src/render/` holds the Three.js scene, camera and visual effects. `src/ui/` holds the HUD,
  menus and shop. `src/audio/` holds the sound. These layers read core state and send input
  through it. They never decide game outcomes.
- `src/platform/` holds input devices, save files and the desktop bridge.
- `electron/` holds the desktop shell: the window, the display options and the save files.
- `src/testing/` and `src/scenarios/` hold the test hook and the scenarios. Only dev and test
  builds include them.

Content (upgrades, hazards, rule twists, opponents, venues) is data in `src/core/content/`.
Everything players see must be our own work: names, characters, art, UI and copy. Never copy
another game's content, and never parody real people. Record every third-party asset in
[docs/assets.md](docs/assets.md).

Read the [review workflow](docs/review-and-merge.md) before submitting changes. The work order is
in the [roadmap](docs/roadmap.md).
