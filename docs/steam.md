# Steam

The desktop build hands the player's achievements to Steam and keeps their saves in Steam Cloud,
through [`steamworks.js`](https://github.com/ceifa/steamworks.js). All of it is in `electron/steam/`.
The page knows nothing of Steam: the bridge goes by the files the page saves.

**The game never needs Steam.** Without an app ID the library isn't even loaded. If the library or
its DLL is missing, or Steam isn't running, doesn't own the game or fails, the bridge says so in the
log and the game plays as it does without it.

**Steam never holds the game up.** Its library is native code whose calls can wait for ever, so it
runs in a process of its own (`worker.ts`, one of Electron's utility processes), and the main process
only sends it messages (`client.ts`). The start waits for it for three seconds at most, and then the
game opens with the saves on this PC and syncs at the next start. A call that takes more than ten
seconds ends that process, and so does closing the game.

## The app ID

The real app ID goes in `STEAM_APP_ID` in `electron/steam/config.ts`. It is `null` for now, so the
bridge is off in every build. Only a packaged game will use it. A development run never does, or its
saves would mix with the real ones of whoever plays it.

The environment variable `OCHE_STEAM_APP_ID` sets an app ID for a single start of any build, or `off`
for none. Only `pnpm steam:test` and CI's test of the packaged game set it to 480, Valve's public test
app. `pnpm e2e:desktop` otherwise turns Steam off, so tests never reach the Steam of whoever runs
them.

When the game is registered:

1. Set `STEAM_APP_ID`.
2. Create an achievement in Steamworks for each entry of `STEAM_ACHIEVEMENTS` (in the same file), with
   that name as its API name. The names and texts for players are in
   `src/core/meta/achievements.ts`. The client sets them, not a server.
3. Turn on Steam Cloud with 10 MB and 10 files per user. The game uses one file of well under 1 MB.
   Leave Auto-Cloud without any path: it would copy the save files past the rules below.
4. Add the **Visual C++ Redistributable for Visual Studio 2015–2022 (x64)** to the game's
   redistributables in Steamworks. Steam's library needs its `VCRUNTIME140.dll`, which not every
   Windows has. Without it the game plays, but without Steam, and the log says
   `the Steam library can't be loaded`.
5. Publish the changes in Steamworks, and go through the live test again with the real app:
   `pnpm steam:test --app <the ID>`. **That plays on the game's real cloud file.** Don't start the game
   itself on any PC from the first of these tests until `--clean`, and clean up straight after them:
   it puts back what was there before the first test, and anything played in between is gone.
6. Then start the packaged build from Steam itself, on two real PCs. The log says
   `on, as app <the ID>`, and Steam stops showing the game as running after it quits. Play on the first
   PC, wait three seconds and quit, and wait until Steam has synced. The second PC then offers the same
   run. This is what decides whether saves travel between PCs.

The package holds Valve's `steam_api64.dll`. Valve's SDK agreement allows shipping it with a game,
and using the SDK means accepting that agreement. Whoever publishes the game does that. The licenses
of everything else in the library are in the package ([assets.md](assets.md)).

## Achievements

A profile's achievements are the truth. The bridge only sends them, and nothing Steam has changes the
profile. All of them are sent again after each start, so what was earned without Steam arrives later,
and what Steam doesn't take is tried again while the game runs. The log names those that Steam keeps
refusing: they are missing or misspelled in Steamworks, or Steam hasn't loaded the player's stats. A
reset of the profile doesn't take
them away on Steam.

A new achievement needs a line in `STEAM_ACHIEVEMENTS` and an entry in Steamworks. A test fails
without the line. Don't change a name that players may have.

## Cloud saves

One file, `oche-saves.json`, holds the run and the profile together. The two always stay a pair, since
a profile knows how much of its own run it has counted.

- **At the start**, before the page reads its saves, the bridge brings the cloud's copy and this PC's
  together.
- **While the game runs**, saves are sent 1.5 seconds after the last one, and at the latest after ten.
  Nothing is taken from the cloud then.
- **As the game quits**, nothing is synced. What was saved in the last moments is sent at the next
  start.

Each copy names the uploads it goes on from, as commits do, so no clock decides which one is newer. It
remembers the last 500 starts of the game.

| What the bridge finds                           | What it does                                                                                                   |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| One copy goes on from the other                 | The newer pair replaces the older one.                                                                         |
| The cloud has a copy this PC knows already      | This PC's saves count, however old the cloud's copy is.                                                        |
| Both were played on, or nobody can say          | One pair stays, and takes from the other what can't count twice.                                               |
| The progress was reset on one side              | That side stays, and takes nothing.                                                                            |
| One side is damaged                             | The other side is used. A damaged copy from the cloud is kept as `cloud.corrupt.save`.                         |
| This PC's saves have lost something             | They are joined with what they were at the last sync, as if both had been played on.                           |
| One side comes from a newer version of the game | Both stay as they are, and nothing is synced until the game is updated.                                        |
| Another program holds a save                    | It is replaced later, or both sides stay as they are until the next start. The page never sees half of a pair. |
| Another Steam account is signed in on this PC   | The bridge stays off, so two players' saves never mix. Deleting the `steam` folder beside `saves` allows it.   |

**When both PCs were played on** (`electron/steam/pair.ts`), the pair that stays is, by the first of
these that tells them apart:

1. the one whose run isn't known to be over elsewhere, or left behind long ago, so no finished run
   comes back;
2. the one that has a run at all;
3. of the same run, the one that came further: the one that is over, then the one with more legs won,
   and only with as many of them the one with more legs played or darts thrown, so a leg lost with a
   spare left never counts for more than one that was won;
4. the one that has counted the other's run and gone on to another;
5. the one that has counted more darts.

It keeps its run and everything it has counted. The other profile adds its unlocks and achievements,
its better bests, each total where its own is higher, and the better score of each daily run's day
(`src/core/meta/merge.ts`). **Nothing is ever added up.** So when two PCs were played apart, the totals
are those of the PC that has more, and may miss some of the other's darts. They never show more than was
played, and no unlock or achievement is lost.

**What makes way** is kept beside the saves when it holds anything more, such as a run in play that
came further than on the PC where it ended. The PC that finds the conflict keeps it, run and profile
under one number: `run.conflict.1.save` with `profile.conflict.1.save`, and so on. There are eight at
most, and then the oldest makes room. The usual backups hold the new pair then, so the page can't
count old play again from them. When the new pair has no run, the old run's files are removed.

**Replacing two files** can't be done in one step, so the bridge writes down what it replaces first,
in `steam/sync.json`. If the game stops or a file is held, the page gets the new pair all the same,
and the files follow, at the next start if need be. `steam/sync.json` also holds what was synced last,
and `steam/account.json` the account the saves belong to.

What this can't do:

- There is one run. The other one of a conflict can only be brought back by hand, from its copy. The
  visits of the leg it was in aren't counted.
- The daily run isn't synced. It waits on the PC it was started on, and its tries and scores are in the
  profile. When two profiles are joined, each day keeps the better score and the higher number of tries.
  The profile that stays may not know the daily run of the other PC, which would then count twice. So
  unless both had counted the same daily runs, those started before that count no further on either PC.
  They can be played on, and still improve their day's best. The next one counts as usual.
- A PC that joins the cloud's progress for the first time may have a daily run in play whose score no
  longer improves. So may two PCs that were both reset since they last synced. Run numbers only compare
  between PCs that share a history, and the joined profile keeps the higher number of the two last resets,
  or of the runs before profile version 4. What the run had reached stays, and the next one counts as usual.
- After a reset on another PC, nothing counts of the daily run this PC has from before it, its score
  included. The bridge gives it a number from before the reset (`electron/steam/replacement.ts`), and
  leaves the daily run's files alone otherwise.
- A reset wins over everything played elsewhere before that PC has heard of it. That play is only in
  the copy.
- A PC that was reset before it ever synced takes the cloud's progress, since it had no part in it.
- A run that was lost on one PC can still be played on the other while its end isn't sent: when the
  game was quit within about 1.5 seconds, or was offline. It ends there too once the first PC is back.
- After damaged files, a few darts can count twice, and a PC that goes on from a backup sends nothing
  until its next save.
- When the game is killed while a call to Steam hangs, the Steam process stays until that call ends or
  someone ends it. Steam shows the game as running until then.

## The live test

The tests use a stand-in for Steam (`electron/testing/fake-steam.ts`). The real one takes a person,
since it needs a signed-in account:

```sh
pnpm steam:test
```

It builds the game and starts it as Valve's test app, on saves of its own in
`%APPDATA%\Oche Steam Test\480`. **It uses your Steam account:** friends see you play Spacewar, and
the test's achievements and cloud file are yours until you clean up. Steam keeps the time you played,
and nobody can take that away. So start Steam before the first test: it notes what you have, to give
that back later. The terminal shows what the bridge does, in lines that begin with `oche: Steam:`.

1. **Connects.** With Steam running, the terminal says `on, as app 480` and
   `the saves are in step with the cloud`. The game opens without a noticeable wait.
2. **Achievements.** Win a leg. Steam lists _Winner_ (`ACH_WIN_ONE_GAME`) for Spacewar. A first visit
   of 100 and a first finished run bring one each as well.
3. **Second PC.** Finish a visit in the middle of a run, **wait three seconds** and quit. What is saved
   in the last moment isn't sent any more. Start `pnpm steam:test --pc 2`. The title offers that run,
   and the stats are the same. Both "PCs" are folders on this one and share Steam's local copy of the
   file, so steps 3, 5 and 6 test the bridge, and not that Steam uploads anything. The next step does.
4. **Leaves the PC.** Quit the game. Steam stops showing Spacewar as running. Then open
   [Steam's list of cloud files](https://store.steampowered.com/account/remotestorage) in a browser:
   under Spacewar there is an `oche-saves.json` from just now. If you have a second real PC, start
   `pnpm steam:test` there as well: it should offer the same run. If the file isn't in the list, or the
   second PC doesn't offer the run, that may be because the test starts the game outside Steam. Steam
   syncs before and after a session, and it isn't known whether that holds for such a start. The
   packaged build started from Steam decides it, once the game is registered.

   Clean up on the second PC first. Then wait until Steam's list shows that change, and only then
   clean up on this one, which knows what you had before.
5. **Conflict.** Win a leg as PC 2, wait three seconds and quit. Play another leg on PC 1 with
   `pnpm steam:test --offline`, quit, and start `pnpm steam:test`. The terminal says
   `both this PC and another one were played on`. The title offers one of the two runs, the stats show
   the higher of each number and no sum, and `480\pc-1\saves` has a `run.conflict.1.save` unless one
   side had everything of the other.
6. **Without Steam.** Exit Steam and start `pnpm steam:test`. The terminal says
   `Steam didn't let the game in`, and the game plays as usual. Play on and quit, start Steam, and
   start the test again: the terminal says `the saves are in step with the cloud`, and `--pc 2` has
   what you played. If you have earned a new one of the achievements of step 2, it arrives too.
7. **Steam goes away.** Exit Steam while the game runs. The game plays on, and quits as usual.
8. **Clean up.** With Steam running, `pnpm steam:test --clean` takes away the achievements you didn't
   have before, puts the cloud file back as it was, and deletes the test's saves. If Steam doesn't
   answer, it says so and leaves everything for another try.
