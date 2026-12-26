# Store texts

Drafts for the Steam page. Copy them from `test-results/store/description.md`, which `pnpm store:shots` writes with
the game's name filled in. Each paragraph is one line, because Steam keeps line breaks.
`src/scenarios/store/texts.test.ts` checks the numbers against the game's content.

## Short description

A darts roguelite. Play 13 legs of 501 through four venues, spend your gold on upgrades between them, and beat the boss of each under a house rule. The board turns, the lights fail and smoke drifts over the numbers. You still have to finish on a double.

## About this game

{name} is a darts game built as a run. You start in the back room of a pub and play 13 legs to the league final. Each leg is 501 down to nothing, and the last dart has to be a double or the bull.

You throw every dart yourself. Aim against the sway of your own hand, hold your breath to steady it, and let go.

**Every dart pays**

Singles pay a little gold, trebles and the bull the most, and a 180 or a checkout pays more the louder the crowd is. Between legs you spend it in the shop. 40 upgrades change how you throw and what your darts are worth: wider doubles, a steadier hand, more gold for every treble. Each belongs to one or two of five sets, which pay a bonus once you hold enough of one, and your dart case only has a few slots. Every shop also sells fresh flights and a bar towel, two cheap extras that belong to no set.

**Every pub fights back**

Seventeen hazards build up while a leg goes on. The board turns, smoke drifts across it, the swell rocks it, ice creeps over the trebles and doubles, and the lights fail. The longer a leg takes, the worse it gets.

**Pick your opponent**

From the second venue on you choose between two of the regulars. The riskier one throws better and pays more. Seventeen rule twists change single legs: a shorter clock, a lower start, money on one number. At the end of each venue a boss waits with a house rule. One of them shuts a quarter of the board.

**Another night**

Three nights of rising difficulty, three more sets of darts to unlock and start a run with, and a record book with your averages, your best visits and 25 achievements. A lost run still counts towards new darts and upgrades.

## Features

- 13 legs through four venues: The Back Room, The Harbour Bar, The Ski Lodge and The League Final
- 36 opponents with their own faces and opinions: 18 have a habit that changes the leg, ten throw better or worse as it goes, and eight are bosses with a house rule, two for every venue
- 40 upgrades, five sets, 17 hazards and 17 rule twists
- Two ways to throw with the mouse, and playable with a gamepad
- Controls you can remap, three text sizes, colours for colour-blind players, reduced motion and an aim assist
- A short lesson for anyone who has never counted down from 501
- Single-player, offline, in English

## Tags

Steam uses up to 20 and weighs the first ones most. Set them in Steamworks' tag wizard, which only offers the
tags Steam has, so check each one there ([Steam Tags](https://partner.steamgames.com/doc/store/tags)). In this
order:

1. Sports
2. Roguelite
3. Arcade
4. Casual
5. Singleplayer
6. Score Attack
7. Funny
8. Stylized
9. 3D
10. Replay Value
11. Difficult
12. Controller
13. Atmospheric
14. Indie

If the wizard offers a tag for darts, put it first.

## System requirements

**Guesses, except where it says otherwise.** Nobody has measured the game on a weak PC. Measure the minimum on a real
one before the page goes up.

|           | Minimum                                        | Recommended                                 |
| --------- | ---------------------------------------------- | ------------------------------------------- |
| System    | Windows 10, 64-bit (the build is 64-bit only)  | Windows 11, 64-bit (guess)                  |
| Processor | Two cores at 2.5 GHz (guess)                   | Four cores at 3 GHz (guess)                 |
| Memory    | 4 GB (guess)                                   | 8 GB (guess)                                |
| Graphics  | Integrated graphics with WebGL 2 (guess)       | A graphics card with 2 GB of memory (guess) |
| Storage   | 500 MB (guess: read it off the finished build) | 500 MB (guess)                              |

## AI disclosure

Steam's [content survey](https://partner.steamgames.com/doc/gettingstarted/contentsurvey) asks whether AI made
any of the content that ships with the game or is used to sell it, such as art, sound, story or translations. Tools
that only help with the work aren't its subject. **This is a draft for the maintainer, who knows how each part was
made and has to correct it before it is sent.**

What the repository shows (`docs/assets.md`):

- The only outside assets a player sees are three typefaces, by named authors under an open licence.
- There are no image files from an image generator and no recordings. The program draws the rooms, the people and
  the portraits, and makes the sound from its own code.
- The game generates nothing with AI while it runs. Its opponents follow written rules and chance.

What the repository can't show is who or what wrote that code, the tunes in it and the texts. If AI tools wrote any of
them, the answer is yes, and this can be the text:

> Parts of the game's code were written with the help of AI tools, including code that draws its pictures and
> makes its music and sounds, and parts of its texts. **[The maintainer has to confirm this sentence or take it
> out:]** All of it was directed, reviewed and tested by the developer. The game contains no pictures or recordings from an AI generator, and generates nothing with AI
> while it is played.

The repository can't show the sentence marked above either: it says what a person did.

If they didn't, the answer is no and no text is needed.
