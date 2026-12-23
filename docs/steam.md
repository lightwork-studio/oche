# Steam

The desktop build hands the player's achievements to Steam and keeps their saves in Steam Cloud,
through [`steamworks.js`](https://github.com/ceifa/steamworks.js). All of it is in the main process,
in `electron/steam/`. The page knows nothing of Steam: the bridge goes by the files the page saves.

**The game never needs Steam.** Without an app ID the library isn't even loaded. If the library or
its DLL is missing, or Steam isn't running, doesn't own the game or fails, the bridge writes one line
to the log and the game plays as it does without it. It holds up the start for at most about three
seconds. A call to Steam that is already under way can't be interrupted.

## The app ID

The real app ID goes in `STEAM_APP_ID` in `electron/steam/config.ts`. It is `null` for now, so the
bridge is off in every build.

The environment variable `OCHE_STEAM_APP_ID` sets another one for a single start, or `off` for none.
Only `pnpm steam:test` and CI's test of the packaged game set it to 480, Valve's public test app.
`pnpm e2e:desktop` otherwise turns Steam off, so tests never reach the Steam of whoever runs them.

When the game is registered:

1. Set `STEAM_APP_ID`.
2. Create an achievement in Steamworks for each entry of `STEAM_ACHIEVEMENTS`
   (`electron/steam/achievements.ts`), with that name as its API name. The names and texts for
   players are in `src/core/meta/achievements.ts`. The client sets them, not a server.
3. Turn on Steam Cloud with 10 MB and 10 files per user. The game uses one file of well under 1 MB.
   Leave Auto-Cloud without any path: it would copy the save files past the rules below.
4. Publish the changes in Steamworks, and go through the live test again with the real app.
5. Add the licence texts of the Rust libraries that are built into `steamworks.js`. Its package names
   only its own licence, which the game ships in `licenses/`.

The package holds Valve's `steam_api64.dll`. Valve's SDK agreement allows shipping it with a game,
and using the SDK means accepting that agreement. Whoever publishes the game does that.

## Achievements

A profile's achievements are the truth. The bridge only sends them, and nothing Steam has changes the
profile. All of them are sent again at each start, so what was earned without Steam arrives later,
and what Steam doesn't take is tried again while the game runs. A reset of the profile doesn't take
them away on Steam.

A new achievement needs a line in `STEAM_ACHIEVEMENTS` and an entry in Steamworks. A test fails
without the line. Don't change a name that players may have.

## Cloud saves

One file, `oche-saves.json`, holds the run and the profile together, so they always fit each other.

- **At the start**, before the page reads its saves, the bridge brings the cloud's copy and this PC's
  together.
- **While the game runs**, saves are sent 1.5 seconds after the last one, and at the latest after ten.
  Nothing is taken from the cloud then.
- **As the game quits**, nothing is synced. What was saved in the last moments is sent at the next
  start.

Each copy names the uploads it goes on from, as commits do, so no clock decides which one is newer:

| What the bridge finds                           | What it does                                                                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Only one side has changed                       | That side counts.                                                                                                             |
| The cloud has a copy this PC knows already      | This PC's saves count, however old the cloud's copy is.                                                                       |
| Both have changed                               | The profiles are joined. The run still being played stays, or else the one that came further. Both PCs' copies are kept.      |
| One side is damaged                             | The other side is used. The damaged file is kept.                                                                             |
| One side comes from a newer version of the game | Both stay as they are, and nothing is synced until the game is updated.                                                       |
| Another program holds a save                    | Both stay as they are until the next start.                                                                                   |
| Another Steam account is signed in on this PC   | The bridge stays off, so two players' saves never mix. Deleting the `steam` folder beside `saves` gives them to that account. |

**Joining two profiles** (`src/core/meta/merge.ts`) adds up what each PC counted since the two were
last the same. Bests take the better one, and unlocks and achievements are everything either has. A
new field of the profile has to be joined there too.

**What a conflict replaces** is kept beside the saves as `run.conflict.1.save`,
`profile.conflict.1.save` and so on, the newest first and eight of each at most. The usual backups are
kept as well. `steam/sync.json` remembers what was synced last. It holds no progress of its own.

What this can't do:

- When nobody knows what two profiles have in common, the higher of each number counts. Adding them
  could count the same legs twice. This happens after a lost `sync.json`, or when two PCs that each
  have more than eight runs behind them sync for the first time.
- There is one run. The other one of a conflict can only be brought back by hand, from its copy. The
  visits of its unfinished leg aren't counted.
- A run that was finished on both PCs counts as one started and two finished.

## The live test

The tests use a stand-in for Steam (`electron/testing/fake-steam.ts`). The real one takes a person,
since it needs a signed-in account:

```sh
pnpm steam:test
```

It builds the game and starts it as Valve's test app, on saves of its own in
`%APPDATA%\Oche Steam Test`. **It uses your Steam account:** friends see you play Spacewar, and the
test's achievements and cloud file are yours until you clean up. The terminal shows what the bridge
does, in lines that begin with `oche: Steam:`.

1. **Connects.** With Steam running, the terminal says `on, as app 480` and
   `the saves are in step with the cloud`. The game opens without a noticeable wait.
2. **Achievements.** Win a leg. Steam lists _Winner_ (`ACH_WIN_ONE_GAME`) for Spacewar. A first visit
   of 100 and a first finished run bring one each as well.
3. **Second PC.** Quit in the middle of a run and start `pnpm steam:test --pc 2`. The title offers
   that run, and the stats are the same.
4. **Conflict.** Play on as PC 2 and quit. Play PC 1 with `pnpm steam:test --offline`, quit, and start
   `pnpm steam:test`. The stats hold the legs of both, and `pc-1\saves` has a `run.conflict.1.save`.
5. **Without Steam.** Exit Steam and start `pnpm steam:test`. The terminal says
   `Steam didn't let the game in`, and the game plays as usual. Quit, start Steam, and start the test
   again: what you earned meanwhile arrives.
6. **Steam goes away.** Exit Steam while the game runs. The game plays on, and quits as usual.
7. **Clean up.** With Steam running, `pnpm steam:test --clean` takes away the achievements, the cloud
   file and the test's saves.
