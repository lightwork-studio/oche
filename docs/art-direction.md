# Art direction

How Oche looks and talks: the mood, the voice, the cast, the palette, the type, the shapes and the
UI kit the HUD, the shop and the menus are built from. The kit lives in
[`src/ui/kit.css`](../src/ui/kit.css). The screens place it in
[`src/ui/hud.css`](../src/ui/hud.css), and the cast's portraits and banter in
[`src/ui/cast.css`](../src/ui/cast.css). [`src/ui/kit.test.ts`](../src/ui/kit.test.ts)
checks that this page lists every token and component of the kit, that text and the focus ring meet
the contrast targets below, and that the reference screenshots are here.

## The mood: league night

A local pub darts league on a weeknight. Not a stage, not a stadium: the back room of a pub, the
board in its cabinet, the scores chalked up beside it, the next fixture pinned to the wall.

- **Warm tungsten light.** Pools of amber from low bulbs over dark corners. The UI sits in that
  light: warm, dark surfaces, and highlights in brass rather than white.
- **Worn wood.** Panels are stained wood with a thin brass edge, like the cabinet and the bar
  top. Big cards have a brass tack in each corner, like a notice pinned up.
- **Chalkboard scores.** The scoreboard is slate in a wooden frame, and the scores are chalked by
  hand. This is the one place the hand lettering goes, so the scores look like nothing else.
- **Beer mats and fixture cards.** What the player picks from is printed on card stock: the
  shop's offers are beer mats on the counter, and the next opponents are league fixture cards
  with an enamel band across the top. The starting styles are cards of the same kind.
- **Enamel league badges.** Small plates of coloured enamel with a brass rim: the leg number,
  "Out" on the checkout route, the band on a fixture card.
- **Hand-lettered signage.** Titles are painted signs: a heavy slab face with a dark shade under
  it, as a signwriter would paint over a bar.
- **Felt** is the green of the oche mat and the card table. The UI keeps green for the checkout
  and the uncommon rarity, and always prints the word beside it, so it never has to tell red from
  green by colour.

**Readable first.** The scores, the visit timer, the darts left and the checkout route must read
at a glance over the 3D board. Texture stays in the backgrounds and the frames, never in the
numbers' strokes. The chalk is a light dusting, and every panel is opaque enough that what
shows through it never decides whether its text reads.

**Our own.** Everything here is original. Nothing borrows another game's look, layout, palette, type
or wording, and no real brand, brewery, pub, league or person appears. A venue, a beer mat or a
badge carries our own invented names only.

### Venues

The four rooms are in [`src/render/venues/`](../src/render/venues/), one file each. All of them are
league night: one warm lamp on the board, dark corners, worn materials. At a glance they differ by
the shape round the board, the wall's colour and the second light.

| Venue            | Round the board           | Wall and light                                 | Board skin                          | Signature visual hazard                                      |
| ---------------- | ------------------------- | ---------------------------------------------- | ----------------------------------- | ------------------------------------------------------------ |
| The Back Room    | An open oak cabinet       | Red brick over panelling, amber                | Black and cream, red and green      | Smoke drifts through the lamplight                           |
| The Harbour Bar  | A lifebuoy                | Teal boards, two lanterns, moonlit portholes   | Navy and sailcloth, orange and teal | The lamps, their shadows and the horizon sway with the waves |
| The Ski Lodge    | Pine slice, crossed skis  | Brown logs, hearth glow, a blue window         | Larch and birch, berry and ice blue | Frost creeps over the board's edge, up to the doubles        |
| The League Final | An octagon of light bulbs | Claret velvet, gold fringe, violet stage light | Black and cream, gold and claret    | Follow spots sweep the board, cameras flash in the crowd     |

- **The League Final is the league in its best clothes:** the town hall's stage, borrowed for a
  night. It isn't on the ladder until M4.T5. Its scene is the scenario `venue-league-final`.
- **A hazard distracts, and never hides the target.** It is only drawn: it changes no throw and no
  score. Every ring still reads and every number keeps 3:1 against the board at the hazard's worst
  moment. Each hazard repeats, the smoke every 182 s and the follow spots every 28.8 s, so its worst
  moment is known, and `e2e/venues.spec.ts` checks the board there. The weakest number is at about
  3.2:1 through the smoke, the follow spots and the frost, so none of them has room to get
  stronger. The smoke is a neutral grey, so the darts' flights stand out in it. A hazard
  moves slowly, it calms down with reduced motion, and the camera flashes, at most two in any
  second, then stop.
- **The hazards of a leg are something else.** The table's are the room's own and always there. A
  leg's _Smoke Break_, _Spotlight_, _Black Ice_ or _Heavy Swell_ (`src/core/content/venue-hazards.ts`)
  builds up while it is played, works against the throw and is listed in the HUD. They are drawn in
  [`src/render/hazards/`](../src/render/hazards/), over the room's, and may cover more: the smoke
  hides a number, but for three seconds at most and never the whole board, and the spotlight's dark
  leaves every number at 3:1 or better. `e2e/hazards.spec.ts` checks both, with reduced motion too.
  The ice lies only on what the rings have lost, so it never covers a bed that scores. In a swell the
  lifebuoy swings with the board. The jukebox lights the wall behind the cabinet, pink for a quick
  record and blue for a slow one, in beats of a second or longer.
- **Skins** are in [`src/render/board/skins.ts`](../src/render/board/skins.ts). They change colours
  only. A ring stands off the beds beside it by 3:1, the light and dark beds off each other and
  the numbers off the surround by 7:1. Each skin has its two ring colours in one place, for
  the colour-blind safe palette (`safeRings`).
- **Every venue has room for its crowd** (`Venue.crowd`), in view and clear of the board. See
  [The crowd and the big moments](#the-crowd-and-the-big-moments).
- **Everything is made in code,** textures included, so there are no asset files.

### The tour's halls

A career's tour plays in two more rooms (`HallId`). They aren't on the ladder, and have no hazard: what
makes them hard is who else is there. `src/render/career-venues.ts` says which event is played where, and
the board and its colours are the same in all of them (`TOUR_SKIN`).

- **The sports hall** (`venues/sports-hall.ts`) is where nobody watches: painted blocks, wall bars and a
  hoop folded away, a grey partition with foam mats round the board, the boards of others to the left and
  right, a referee's desk with a lamp and a screen, and folding chairs that stay empty. It is lit like a
  gym, evenly and a little green, and still the board is the brightest thing in it. All that moves is one
  bad strip light far at the back.
- **The big stage** (`venues/big-stage.ts`) is everything that is on television: a round surround with a
  ring of light, an ornament behind it, a wall of screens, two towers of lamps, and a dark hall at long
  tables in front. It is one build, and each kind of event dresses it (`venues/big-stage-looks.ts`): a
  colour, an ornament and a picture for the screens.

| Look             | Colours               | Ornament | On the screens             |
| ---------------- | --------------------- | -------- | -------------------------- |
| `stage-tour`     | Royal blue and brass  | A star   | Rays                       |
| `stage-thursday` | Violet, pink and cyan | Chevrons | Bands of light             |
| `stage-seaside`  | Sea green and coral   | A shell  | A pier, a big wheel, waves |
| `stage-world`    | Bottle green and gold | A laurel | Fans of gold line, sparks  |

- **Nothing on the stage moves while a match is on.** Its lamps glow at half their light, so the board wins.
- **The walk-on** (`src/render/walk-on.ts`) comes before a match there: the lights go over to the player's
  colour, beams stand behind the board, the house cheers, and the player's name and nickname stand over the
  stage for five seconds. One press ends it. With reduced motion there is none.

![The sports hall, with a match of a Floor Event on](art-direction/sports-hall.png)

_The sports hall (`career-board`): the score of a broadcast in the corner, and nobody watching._

![The big stage in its four looks](art-direction/big-stage.png)

_The big stage (`venue-stage-tour`, `venue-stage-thursday`, `venue-stage-seaside`, `venue-stage-world`)._

![A walk-on](art-direction/walk-on.png)

_The walk-on (`career-walk-on`)._

### Writing tone

The cast talks like a pub league on a weeknight: dry, warm and a little too honest. Everybody has
lost here before, and everybody will be back next week. The guide holds for banter, for the line
about a character on their card, and for any other text with a voice.

**What a line is.** One thought, said at the oche between two darts.

- **Short.** At most 62 characters, two or three lines on the strip, read in one glance while the
  darts are pulled out. Six words are better than ten.
- **Dry.** Understatement, a wrong conclusion, a small complaint. The joke is in what they leave
  out. No puns on darts terms unless the character would be proud of it, and no set-ups that need
  a second line.
- **From their trade.** Each character sees the leg as their day job: the ferry captain has a
  timetable, the net mender looks for the loose end, the lodge keeper has soup. The line should be
  theirs with the name taken off.
- **Plain English,** with British spelling. Everyday words that a player who learnt English at
  school knows. No spelled-out accents, no dialect, no slang that needs a note.
- **About the visit, never the numbers.** A line doesn't name a score, a segment or a venue, so it
  fits every leg it comes up in.

**What a line never does.**

- It doesn't make fun of who somebody is: no jokes about looks, age, body, sex, accent, origin
  or faith. A character's quirk is something they do or insist on.
- It teases, and never sneers. After a bust the player should smile, not feel told off. No
  swearing, no threats, no drunkenness as the joke.
- It names no real person, brand, club, place or song, and quotes nobody's catchphrase, a real
  caller's or a film's.
- It gives no advice. A hint belongs to the UI, where the player can trust it.

**Six moments,** seen from the character's side, with three lines or more for each:

| Moment          | When                                                                      | The note to hit                                  | For example                                   |
| --------------- | ------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| `goodVisit`     | Their visit scores half as much again as their average, from 60 up to 100 | Quietly pleased, or not quietly                  | Peg: "And I changed a barrel while I did it." |
| `bust`          | They bust                                                                 | An excuse nobody believes                        | Walt: "I meant to do that. In about 1987."    |
| `yourGoodVisit` | The player scores 100 or more                                             | Impressed, and trying not to be                  | Desmond: "Do you have a permit for that?"     |
| `yourBust`      | The player busts                                                          | A nudge in the ribs, with a hand on the shoulder | Odile: "Shh. It's all right. Shh."            |
| `win`           | They win the leg                                                          | Gracious, by their own lights                    | Milo: "Huh. Didn't know I was trying."        |
| `lose`          | The player wins the leg                                                   | A good loser with the last word                  | Solveig: "First delay in nineteen years."     |

**The voices.** One way of talking each, so two characters never sound alike.

| Character | Role                 | Voice                                                              |
| --------- | -------------------- | ------------------------------------------------------------------ |
| Walt      | The regular          | Unhurried. Forty years of the same stool and the same excuses.     |
| Frankie   | The pool shark       | Smooth. Always one bet ahead, and in the wrong game.               |
| Peg       | The landlady         | Fond and final. Her house, her rules.                              |
| Len       | The raffle seller    | Calls the draw. Every line is a ticket, and none of them wins.     |
| Moira     | The quiz setter      | Marks your answers. Her decision is final.                         |
| Bram      | The deckhand         | Eager and sorry. Delighted for everybody.                          |
| Nell      | The net mender       | Few words. Judges the workmanship.                                 |
| Solveig   | The ferry captain    | An announcement over the loudspeaker. No contractions.             |
| Osric     | The tide caller      | A small prophecy, mostly after the fact.                           |
| Desmond   | The harbourmaster    | Forms, permits and stamps.                                         |
| Wick      | The lamp keeper      | Gentle gloom from somebody short of company.                       |
| Milo      | The lift attendant   | Could not be less bothered. Mind the bar.                          |
| Berta     | The piste basher     | Shouts over an engine that isn't running. The only one who shouts. |
| Florian   | The ski instructor   | Gives a lesson nobody booked.                                      |
| Ilse      | The mountain guide   | Calm to the point of alarm.                                        |
| Anselm    | The lodge keeper     | Feeds you, whatever happened.                                      |
| Odile     | The avalanche warden | Whispers. Applause is a hazard.                                    |
| Cuthbert  | The treasurer        | Counts the cost of everything, down to the biscuit.                |
| Maud      | The minute taker     | For the record, in the past tense.                                 |
| Agnes     | The sandwich steward | Everybody is dear, and nobody has eaten enough.                    |
| Percy     | The vice chair       | A speech for an office he doesn't hold yet.                        |
| Gideon    | The trophy polisher  | Tender, to a cup. Everything else leaves fingerprints.             |
| Linus     | The first reserve    | Overjoyed to be asked. Expects to be sent back to the bench.       |
| Hortense  | The chair            | Runs every leg as a meeting, and waits for no vote.                |

Capitals are for Berta, and exclamation marks for those who mean them: Berta, Bram, and now and
then somebody carried away. The words are data in
[`src/core/content/cast.ts`](../src/core/content/cast.ts), and the game refuses to load a cast with
a line that is too long, said twice or missing.

**How banter shows.** The line comes up over the opponent's portrait at the bottom left, about half
a second after the dart, so a callout is read first, and is gone after four seconds. It never lies
over the board, the scores or the timer, and never holds the game up. The last word of a leg stays,
on the result card. In a window about as wide as 3:2 or squarer, a notice about the save needs the
room, so the plate and its line are gone until the player dismisses it.

## The cast

Every opponent is a drawn character: a flat, inked portrait with a plain pattern behind it, like the
picture cards that used to come with things. They are SVG, put together in
[`src/ui/portrait.ts`](../src/ui/portrait.ts) from the parts a character's data names, so there are
no image files and they are sharp at any size.

- **Silhouette first.** With the drawing filled in black, everybody is still somebody: a hat, hair
  or a tool of the trade breaks the outline of the head. `e2e/cast.spec.ts` compares them.
- **An expression of their own,** and it goes with the voice: brows, eyes and mouth in a mix nobody
  else has.
- **A palette of their own.** A warm, slightly dusty backdrop that no neighbour on the ladder has,
  two colours of clothes, and the kit's dark card ink for every outline. The colours are the
  character's, not tokens: no text is drawn in them, and nothing is told by them alone, since the
  name always stands beside the portrait.
- **People, not types.** Ages, builds and skin tones are mixed across the trades, and none of them is
  the joke. Nobody resembles a real person or another game's character.

**A new character** is one entry in `cast.ts` with an ID, a name of one word, a role, a line for
the card, a look and the lines, and a habit if they have one. The ladder then lists the ID among a venue's
regulars. IDs are kept in saves, so they
never change. A name, a look or a line can.

## Palette

Every colour that text or a control's state is drawn in is a token, and so is every surface and
tint behind text. The tokens are named for what they do, so a palette swap changes the values and
nothing else.

### Surfaces

| Token                | Value                    | Use                                                            |
| -------------------- | ------------------------ | -------------------------------------------------------------- |
| `--kit-backdrop`     | `rgba(9, 6, 4, 0.82)`    | The dark over the board behind a screen or a result card       |
| `--kit-panel`        | `rgba(30, 20, 14, 0.92)` | Stained wood: the panels over the board                        |
| `--kit-panel-strong` | `rgba(26, 18, 12, 0.97)` | The big cards (menus, shop, summary) and the settings          |
| `--kit-wood`         | `#4a2f1d`                | The frames' wood                                               |
| `--kit-wood-light`   | `#6e4729`                | The frames' lit edge                                           |
| `--kit-wood-dark`    | `#2b1b10`                | The frames' shaded edge, the gear knob                         |
| `--kit-slate`        | `#1d2521`                | The chalkboard                                                 |
| `--kit-slate-deep`   | `#151b18`                | The chalkboard's lower half                                    |
| `--kit-well`         | `rgba(0, 0, 0, 0.34)`    | Sunken tracks and fields: the timer, the crowd meter, the seed |
| `--kit-card`         | `#efe3c7`                | Card stock: beer mats and fixture cards                        |
| `--kit-card-shade`   | `#dfcfac`                | Card stock in shadow, at the foot of a card                    |
| `--kit-key`          | `#fbf4e4`                | A key cap's face                                               |
| `--kit-key-shade`    | `#e3d6ba`                | A key cap's lower face                                         |
| `--kit-key-edge`     | `#8a7656`                | A key cap's rim and the side under it                          |

Tints lie over a surface with text on top, so they count in the contrast checks:

| Token              | Value                       | Use                                           |
| ------------------ | --------------------------- | --------------------------------------------- |
| `--kit-lamp`       | `rgba(255, 214, 160, 0.06)` | Lamplight on the top of a wooden panel        |
| `--kit-haze`       | `rgba(242, 239, 229, 0.06)` | Wiped chalk on the slate, in two patches      |
| `--kit-shine`      | `rgba(255, 255, 255, 0.12)` | The gloss on an enamel badge or plate         |
| `--kit-tint`       | `rgba(244, 234, 214, 0.06)` | A quiet button, an upgrade's row              |
| `--kit-tint-brass` | `rgba(232, 174, 71, 0.12)`  | A quiet button under the pointer or the focus |
| `--kit-card-light` | `rgba(255, 255, 255, 0.35)` | Light on the top of a card                    |
| `--kit-card-stain` | `rgba(120, 84, 40, 0.14)`   | A stain in the corner of a card               |
| `--kit-banner`     | `rgba(14, 9, 6, 0.86)`      | The dark band behind a callout                |

### Ink

| Token                 | Value                       | Use                                                 |
| --------------------- | --------------------------- | --------------------------------------------------- |
| `--kit-ink`           | `#f4ead6`                   | Text on wood                                        |
| `--kit-ink-soft`      | `rgba(244, 234, 214, 0.82)` | Secondary text: lines under titles, values          |
| `--kit-ink-dim`       | `rgba(244, 234, 214, 0.64)` | Labels in small capitals, notes, what is not active |
| `--kit-ink-faint`     | `rgba(244, 234, 214, 0.14)` | Fills only, never text                              |
| `--kit-edge`          | `rgba(244, 234, 214, 0.13)` | Hairlines between groups                            |
| `--kit-chalk`         | `#f2efe5`                   | Chalk on the slate: the scores, the visit           |
| `--kit-chalk-dim`     | `rgba(242, 239, 229, 0.62)` | Chalk rubbed back: the player whose visit it isn't  |
| `--kit-card-ink`      | `#2b1d12`                   | Print on card stock, and on key caps                |
| `--kit-card-ink-soft` | `#5a4633`                   | Secondary print on card stock                       |
| `--kit-card-edge`     | `rgba(43, 29, 18, 0.22)`    | Rules printed on card stock                         |

### Accents

| Token                | Value     | Use                                                                              |
| -------------------- | --------- | -------------------------------------------------------------------------------- |
| `--kit-brass`        | `#e8ae47` | The player's colour, the way on (primary buttons), rims and tacks                |
| `--kit-brass-light`  | `#f7cd70` | Brass in the light: "Your throw", the checkout route, hover                      |
| `--kit-brass-deep`   | `#7d5216` | Brass in shadow: the edge of a brass button or coin                              |
| `--kit-brass-glint`  | `#fbdc8f` | The lit top of a brass button under the pointer or the focus                     |
| `--kit-brass-low`    | `#d6962f` | The foot of a brass button                                                       |
| `--kit-brass-ink`    | `#2a1806` | Text on brass                                                                    |
| `--kit-gold`         | `#f8d46b` | Gold, the currency: the purse, prices on show, the gold float                    |
| `--kit-rival`        | `#78aad6` | The opponent's colour: their name, their throw, a lost leg                       |
| `--kit-alarm`        | `#ff8062` | Bust, out of time, an acting hazard, a seed that isn't valid, the "Sold" stamp   |
| `--kit-good`         | `#a3d983` | Checkout                                                                         |
| `--kit-crowd`        | `#ec8c5c` | The crowd meter                                                                  |
| `--kit-claret`       | `#9a2e29` | Claret enamel: danger buttons, the riskier card's band, a twist's name on a card |
| `--kit-claret-light` | `#b9443c` | Claret in the light                                                              |
| `--kit-claret-glint` | `#be4840` | The lit top of a danger button under the pointer or the focus                    |
| `--kit-navy`         | `#23455d` | Navy enamel: the league plate (leg and venue), the gentler card's band           |
| `--kit-on-enamel`    | `#fbf3e2` | Text on claret or navy enamel                                                    |

### Focus

Keyboard focus is a ring with a thin gap inside it, so the ring stands off the control it goes
round. On wood it is brass with a dark gap. On card stock brass doesn't show (1.3:1), so the ring
is dark with a gap in the card's cream.

With the mouse and the keyboard the browser decides when the ring shows. With a gamepad there is no
pointer to see, so something always has the focus and the ring always shows. A slider's handle is too
small to carry it, so there it goes round the whole row.

| Token                  | Value     | Use                                      |
| ---------------------- | --------- | ---------------------------------------- |
| `--kit-focus`          | `#e8ae47` | The ring on wood, slate and the 3D scene |
| `--kit-focus-gap`      | `#1a120c` | The gap inside it                        |
| `--kit-focus-card`     | `#2b1d12` | The ring on card stock                   |
| `--kit-focus-card-gap` | `#efe3c7` | The gap inside that one                  |

### Rarity

Each rarity has a light tone for marks on wood and a dark ink for print on card stock. The
rarity's name is always printed beside its colour.

| Rarity    | On wood           | On card stock         |
| --------- | ----------------- | --------------------- |
| Common    | `--kit-common`    | `--kit-common-ink`    |
| Uncommon  | `--kit-uncommon`  | `--kit-uncommon-ink`  |
| Rare      | `--kit-rare`      | `--kit-rare-ink`      |
| Legendary | `--kit-legendary` | `--kit-legendary-ink` |

### Contrast targets

The targets are WCAG 2.2 AA: **4.5:1 for all text** (we hold small and large text to the same
bar) and **3:1 for marks that carry state** (rarity edges, hazard pips, the crowd meter, the
focus ring). A see-through surface sits over the 3D scene, which can be any colour, so each pair is
checked twice, with the surface over black and over white, and the worse result counts. A surface
is also checked with the tints that lie on it: a wooden panel with the lamplight and its grain, the
slate with its haze, a card with its light and its stain, enamel with its gloss. `kit.test.ts`
checks every pair in this table, and that no colour is written out in text, behind it or on an edge,
apart from a short list of marks, edges and black shades that carry no dark text.
`e2e/kit.spec.ts` checks the focus ring as the browser draws it.

| Ink                                                                                          | On                                                         | Target |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------ |
| `--kit-ink`, `--kit-ink-soft`, `--kit-ink-dim`, brass, brass light, gold, rival, alarm, good | `--kit-panel`, `--kit-panel-strong`                        | 4.5:1  |
| `--kit-chalk`, `--kit-chalk-dim`, brass, brass light, rival, alarm, good                     | `--kit-slate`, `--kit-slate-deep`                          | 4.5:1  |
| `--kit-card-ink`, `--kit-card-ink-soft`, claret, the four rarity inks                        | `--kit-card`, `--kit-card-shade`                           | 4.5:1  |
| `--kit-brass-ink`                                                                            | brass, brass light, `--kit-brass-low`, `--kit-brass-glint` | 4.5:1  |
| `--kit-on-enamel`                                                                            | claret, claret light, `--kit-claret-glint`, navy           | 4.5:1  |
| `--kit-brass-light`                                                                          | navy                                                       | 4.5:1  |
| `--kit-card-ink`                                                                             | `--kit-key`, `--kit-key-shade`                             | 4.5:1  |
| `--kit-ink`, `--kit-ink-dim`                                                                 | `--kit-tint` on `--kit-panel-strong`                       | 4.5:1  |
| `--kit-brass-light`                                                                          | `--kit-tint-brass` on `--kit-panel-strong`                 | 4.5:1  |
| `--kit-ink`, brass, gold, rival, alarm, good                                                 | `--kit-banner`                                             | 4.5:1  |
| `--kit-focus`                                                                                | `--kit-panel`, `--kit-panel-strong`, `--kit-focus-gap`     | 3:1    |
| `--kit-focus-card`                                                                           | `--kit-card`, `--kit-card-shade`, `--kit-focus-card-gap`   | 3:1    |
| the four rarity tones, alarm, crowd, brass                                                   | `--kit-panel`, `--kit-panel-strong`                        | 3:1    |

Text that sits straight on the 3D scene (the controls line, the callout, the gold float) carries
`--kit-shadow-text` or a dark banner behind it, so it reads on the brightest part of the board.
The number beside the aim, which shows what the aimed field scores once effects change the scoring
([`src/render/aim-points.ts`](../src/render/aim-points.ts)), has the reticle's dark outline instead.
It is small and a little see-through, and fades with the smoke over the aim.
It is brass light with a triangle up for more than the field's plain score, alarm with a triangle
down for less, ink without a triangle for the same, and the word "Bust" for a bust.
A run without hints doesn't show it. The player's text size enlarges it, and the colour-blind safe
palette swaps its colours like the HUD's.

### Colour-blind safety

The settings have colour-blind safe colours. They swap a few token values for the whole HUD
(`src/ui/palette.css`) and the colours of the board's rings (`safeRings` in `src/render/board/skins.ts`),
and nothing else. With them off, nothing changes.

- **The player and the rival** are brass and blue: the yellow–blue axis that red–green colour
  blindness leaves intact, and the two also differ in lightness. Names and "Your throw" say whose
  turn it is in words as well.
- **Nothing is red against green alone.** Bust and checkout are words. The riskier and the gentler
  card differ by their printed label, by hue (claret and navy, which differ in lightness too) and
  by pattern (the riskier band is striped). A running-out timer turns striped as well as alarm
  coloured, and shows its seconds. A rarity always prints its name. An acting hazard brightens
  its name and fills its pips as well as colouring its icon.
- **What the setting swaps:** the board's green and red rings become blue and orange on the classic board. The other
  venues' boards already pass and stay. `--kit-alarm` becomes a rose and `--kit-good` a cyan, and the
  rarity tones and inks go from dark to light as well as round the colours. In the player's dart case,
  where a rarity is only the edge of a row, each also gets a line of its own: dotted, dashed or double. On a starting style's card what it gives is in the
  rarities' blue instead of a green, away from the claret of its price. Both have a sign before them too.
- **What stays:** brass and blue for whose turn it is, and claret and navy for the two cards. They pass as
  they are.
- **How it is measured.** `src/testing/colour-vision.ts` shows a colour as someone with full protanopia,
  deuteranopia or tritanopia sees it, and measures how far apart two are (CIEDE2000, where about 1 is the least
  an eye tells side by side). `palette.test.ts` and `skins.test.ts` hold every pair that means something
  different to a least distance for all three. `kit.test.ts` holds the swapped colours to the
  contrast targets above.

## Typography

Three faces, all under the SIL Open Font License 1.1, which allows bundling them in a commercial,
closed-source game. The files are in `src/ui/fonts/` and the build bundles them, so nothing
loads from a network at runtime. Their licences are in `public/licenses/fonts/`, which every build
copies beside the game. Each has a row in [assets.md](assets.md). The game loads
every face before its first frame (`src/ui/fonts.ts`), so no screen draws in a fallback font. If a
font fails to load, or hasn't answered after 3 seconds, the game starts without it: a wrong font is
better than no game.

| Token              | Face                                                       | Role                                                                                                 |
| ------------------ | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `--kit-font-sign`  | **Bevan** (Vernon Adams), as "Oche Sign"                   | Painted signage: the game's name, screen titles, callouts, offer and opponent names, the shop's gold |
| `--kit-font-chalk` | **Caveat Brush** (Impallari Type), as "Oche Chalk"         | Chalk: the scores, the visit total, the saved run on the title                                       |
| `--kit-font-ui`    | **Signika** (Anna Giedryś), as "Oche UI", 500, 600 and 700 | Everything else: labels, values, buttons, descriptions                                               |

Why these: Bevan is a heavy slab with the warmth of a signwriter's brush, and it holds up in one
word at a large size. Caveat Brush has a dry-brush stroke that passes for chalk while its numerals
stay plain (a 1, a 4 and a 7 never get confused). Signika was drawn for signs and wayfinding, so it
reads at 12u: open letters, a tall x-height, low contrast in the strokes and tabular figures of one
width in all three weights. Its slightly flared, humanist shapes keep the warmth of the painted
signs. It is narrow enough for the side panels. A system font stack would make the game look
like a web page and change from machine to machine.

**Rules.** The sign face is for one to four words at `--kit-text-l` or larger, never for
sentences. The chalk face is for numbers and short notes on a slate, never on wood or card.
Labels are small capitals in the UI face, tracked at about `0.14em`; buttons are capitals at
`--kit-track-caps`. Figures are tabular wherever they change.

### Type scale

Sizes are in `--u`, a 720th of the window height, so the UI scales with the window.

| Token              | Size  | Use                                                                          |
| ------------------ | ----- | ---------------------------------------------------------------------------- |
| `--kit-text-2xs`   | 12u   | Small capitals: labels, rarity, key caps, badges                             |
| `--kit-text-xs`    | 13u   | Notes, the venue, small buttons                                              |
| `--kit-text-s`     | 14u   | Descriptions, hazards, the darts of a visit                                  |
| `--kit-text-m`     | 16u   | Body, buttons, names, banter                                                 |
| `--kit-text-l`     | 19u   | "Your throw", offer names, stats on a card, the name on the opponent's plate |
| `--kit-text-xl`    | 24u   | Opponent names on their cards                                                |
| `--kit-text-2xl`   | 32u   | The shop's title and gold, menu titles                                       |
| `--kit-text-3xl`   | 42u   | Result titles, the visit total, callouts                                     |
| `--kit-text-4xl`   | 54u   | The scores                                                                   |
| `--kit-text-5xl`   | 68u   | The game's name on the title                                                 |
| `--kit-track-caps` | 0.1em | Letter spacing for capitals on buttons and badges                            |

**Larger writing.** The settings have two larger sizes of it, for the whole HUD (`src/ui/text-size.css`).
They only swap the tokens from `--kit-text-2xs` to `--kit-text-xl`: the smallest grow by a third, and what is
large already stays. Where a screen has no room for that, it makes some:
panels by the board are wider where the board leaves room, notes of what was earned are one line, the line with
the controls takes two, the summary has its rows two to a line, the styles leave out where they come from in a
squarer window, and what is for sale and the sets in the shop scroll between its head and its buttons.

`e2e/text-size.spec.ts` looks for writing that is cut off, sticks out or lies over something, on the fifteen
fullest screens in every size and in ten windows from 600×900 to 3440×1440, each once more in letters 8 %
wider. Linux rounds the width of each letter to a whole pixel, which makes a line up to 5 % wider. So **a page
that is full to the edge on one PC is cut off on the next**: leave that much room, and some to spare.

## Shapes, space and depth

- **Radii.** `--kit-radius-s` (4u) for key caps, badges, slots and fields; `--kit-radius-m` (7u)
  for panels and buttons; `--kit-radius-l` (12u) for card stock, which is cut rounder. Rewards
  and switches are full pills.
- **Frames.** The chalkboard's wooden frame is `--kit-frame` wide and painted with
  `--kit-wood-frame`. Wood panels carry `--kit-grain`, a faint vertical grain.
- **Card stock** has a rule printed just inside its edge, in the rarity's ink on a beer mat and in
  `--kit-card-edge` on a fixture card.
- **The visit's slots** are all one width and fit the widest labels, MISS and BULL, with room at
  the sides. A visit of four darts has two rows of two, so its type stays as large.
- **Marks.** The darts left are little chalk darts, hollow once thrown. Gold always comes with a
  brass coin. A sold offer leaves an empty ring on the counter with a "Sold" stamp at an angle.
  The title has a brass rule with a diamond under the name.
- **Space.** `--kit-space-1` (4u), `--kit-space-2` (6u), `--kit-space-3` (8u), `--kit-space-4`
  (12u), `--kit-space-5` (16u) and `--kit-space-6` (24u) for padding, margins and gaps.
- **Depth.** `--kit-shadow-panel` lifts a panel off the scene, `--kit-shadow-lift` lifts a card
  the pointer is on, `--kit-shadow-text` keeps text readable straight on the scene, and
  `--kit-glow-focus` is the ring of keyboard focus, which card stock sets to its dark one. Every
  panel and chalkboard is drawn in a layer of its own (`will-change: transform`), so its edges come
  out the same in every paint whatever else the HUD shows. A new kind of panel needs one too. So do the
  icons of a panel that shows many and is painted again while it stands there, as the shop's trait
  icons do.
- **Chalk dust.** `--kit-chalk-dust` is a fine noise mask (an SVG filter, no file) over the chalk
  numerals, light enough that the strokes stay solid.

## Motion

Only what the player touches moves: a button lifts by `--kit-lift` under the pointer and presses
down by `--kit-press`, a fixture card lifts twice as far, and a switch slides. The card's printed
frame also turns dark, so the pointer still shows when nothing moves. Keyboard focus
doesn't move anything: it shows the ring of `--kit-glow-focus`, since a menu gives its first
button the focus as it opens. Each takes
`--kit-fast` with `--kit-ease`. With reduced motion on (the setting, or the system's when the
setting is left alone), the HUD sets `data-reduced-motion`, and the kit sets `--kit-fast` to 0ms
and `--kit-lift` and `--kit-press` to 0, so nothing slides or lifts. The callout, the gold
float and the banter step with the game's clock and have their own reduced-motion rules in `hud.css`
and `cast.css`: a line of banter then only fades, in place.

### Everything that moves

Reduced motion follows the system's setting until the player picks for themselves in the settings. This is
every motion in the game and what becomes of it. A new one gets a row here, and a calmer form.

| What moves                                | With reduced motion                                            | Where                                   |
| ----------------------------------------- | -------------------------------------------------------------- | --------------------------------------- |
| Buttons, cards and switches in the HUD    | Change at once, without a lift or a slide                      | `kit.css`                               |
| Callouts, the gold float, banter          | Fade in place                                                  | `hud.css`, `cast.css`                   |
| Camera: the punch-in and the push-in      | Gone                                                           | `moments.ts`                            |
| Shake and hit-stop as a dart lands        | Gone                                                           | `juice.ts`                              |
| The player's hand                         | In place or gone, and only opens and closes                    | `hand/hand-motion.ts`                   |
| The streak behind a dart                  | Gone                                                           | `throw-vfx.ts`                          |
| Landing marks                             | Stand still and fade                                           | `landing.ts`                            |
| The change to the other thrower's board   | At once                                                        | `board/changeover.ts`                   |
| Ice sliding with the rings                | At once                                                        | `hazards/ice.ts`                        |
| The crowd                                 | Nobody sways, jumps or claps: they change their pose slowly    | `crowd/crowd-motion.ts`                 |
| Beer mats, flags, snow, confetti          | Gone                                                           | `crowd/crowd-view.ts`                   |
| Back Room: smoke in the lamplight         | A quarter of the speed, half as thick                          | `venues/ambience.ts`                    |
| Harbour Bar: the room's lean, the horizon | A fifth of the lean, at half the speed                         | `venues/ambience.ts`                    |
| Ski Lodge: frost, fire, snow outside      | The frost stands still, the rest runs at a third of the speed  | `venues/ambience.ts`                    |
| League Final: spots, bulbs, flashes       | The spots rest beside the board, the bulbs glow, no flash      | `venues/ambience.ts`, `league-final.ts` |
| Sports hall: one bad strip light          | Steady                                                         | `venues/sports-hall.ts`                 |
| Big stage: a player's walk-on             | None: the match begins at once                                 | `walk-on.ts`, `venues/big-stage.ts`     |
| Power cut: the lights dip                 | A third as deep, and slower                                    | `flicker.ts`                            |
| Smoke hazard, spotlight, jukebox          | No churn, no sweep over the room, no beat. They cover the same | `hazards/hazard-show.ts`                |

These **stay as they are**, because they are the game and not its dress. The rules decide where a dart
lands with them, so a calmer picture would show the player something that isn't so:

- the reticle's sway and drift, and how it follows the hand. The settings' sway assist makes it steadier;
- a board that spins, swings or rides the heavy swell, and the darts in it;
- a sticky floor that holds the aim back, and the smoke and the light as they move over the board;
- a dart's flight, which is a quarter of a second;
- the points beside the aim, which go where the aim goes and fade with the smoke. Nothing in them moves by
  itself.

## The hand and the darts

The player's hand is the one part of the player on screen, so it says who they are: a league
regular in the league's blue shirt, with a cream cuff turned back over a brass band and a brass
button. It is carved rather than detailed, one soft shape with no lines drawn on it, lit from the
upper left as if by the lamp over the board. It is built in code (`src/render/hand/`).

- **Room.** The hand lives in the lower right corner. It never reaches the board, its numbers,
  anywhere the reticle can aim, or a HUD panel, in any window from 16:9 to 2:3. In a window narrower than
  about 4:3 the arm comes in from the right edge instead of from below, above the settings' button and
  the line of help, and the hand is a little smaller where the board leaves it less room.
- **Motion.** It brings a dart up, holds it, draws it back a little, lets go on the click and
  follows through, then drops away for the next dart. A click never waits for it.
- **The dart** leaves the hand at the hand's size, trailing a thin streak of brass light with a dark
  edge, so it shows on every venue's surround.
- **Landing marks** are drawn round the dart's point in chalk and brass with a dark edge, and are
  gone in under a second. Each ring has its own shape, so none of them depends on colour: a puff of
  specks for a single, two rings for a double, three rings and a burst for a treble, a dashed ring
  for the outer bull, a flash and a sunburst for the bull, and a chalked cross with falling dust for
  a miss.
- **Reduced motion.** The hand stays in place and only opens and closes, the trail is left out, and
  the marks stand still and fade.

![The player's hand holding a dart, ready to throw](art-direction/hand.png)

_The hand drawn back, ready to throw (`hand-rest`)._

**The reticle with the Flick controls.** While the button is held the reticle's ring closes and an arrow
over it points up: the hand has the dart, and this is the way to push. The mouse pointer is gone for that
moment and the reticle stays where it was. It opens again as the dart leaves or the player draws back.

## The crowd and the big moments

The crowd are silhouettes with their backs to the player, watching the board: carved shapes, near
black, with the lamp over the board caught on their heads and shoulders and the room's second light
down one side. They have headwear, hair, ears and glasses, and no faces. They stand in the strip
under the board, the one place that is free in every window, a little smaller than life, like the
hand. They are built in code (`src/render/crowd/`), and `seats.ts` says who stands where.

- **Each venue has its own people:** a handful of regulars in the Back Room, dockers in woollen
  hats at the Harbour Bar, bobble hats in the Ski Lodge, and row behind row of heads in violet
  light at the League Final.
- **What they do is what you hear.** At rest they sway, look about and drink, more of it the fuller
  the crowd meter is. When one dart can win the leg they lean in and go still. They jump for the
  player's 180 and checkout, clap for the opponent's, and put their hands to their heads at a bust.
  The reaction is the one the sound plays (`Cues.crowd` in `src/render/juice.ts`). A second one, as
  when a checkout wins the run, comes in over the first, so arms that are up stay up. A pause breaks
  a reaction off: its sound fades out, and the crowd settles as play goes on.
- **Never in the way.** No head, hand or glass comes in front of the board or its numbers, and the
  HUD, the banter and the player's hand are drawn over them.
- **The camera** punches in on the dart that made a 180 or a checkout, and is home before the next
  throw. A click sends it home at once. While the player stands on a double with their last two
  darts it pushes in slowly, less in a window narrower than 3:2 and not at all from about 4:3 on,
  where the hand has no room beside the settings button. Only the picture is enlarged
  (`Stage.zoom`): the aim, the reticle's point on the board and the dart's landing are the same
  with a move as without.
- **In the air:** beer mats in the Back Room, signal flags at the Harbour Bar, snow in the Ski Lodge
  and confetti at the League Final, for the player's own moments: some for a 180, more for a
  checkout, most for a won run. They keep to the sides of the board. The light on the crowd swells
  once with them, and nothing flashes.
- **Reduced motion.** The camera stays put, nothing flies, and nobody sways, jumps or claps: they
  raise their arms or bow their heads once, slowly.

![A 180 at the League Final: the hall with its arms up under falling confetti](art-direction/crowd.png)

_A 180 at the League Final (`crowd-league-final`)._

## Components

| Component        | Class                                       | What it is                                                                                                |
| ---------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Panel            | `.hud-panel`                                | Stained wood with a brass hairline. Every panel over the board, the big cards, the settings.              |
| Chalkboard       | `.hud-chalkboard`                           | Slate in a wooden frame: the scoreboard and the visit.                                                    |
| Chalk numerals   | `.hud-chalk`                                | The chalk face with its dust: the scores and the visit total.                                             |
| Primary button   | `.hud-action`                               | Brass enamel with dark text. The way on: Continue, Resume, New run, and "Yours for" on an offer.          |
| Secondary button | `.hud-action` `.hud-action-quiet`           | A quiet outline that warms to brass on hover: Settings, Reroll, "Pawn", Main menu.                        |
| Danger button    | `.hud-action` `.hud-action-danger`          | Claret enamel, for a step that throws something away: starting a new run over a saved one.                |
| Disabled button  | `.hud-action:disabled`                      | A dashed outline: a buy the player can't pay for.                                                         |
| Price            | `.hud-price` in a `.hud-priced` button      | The brass coin (`.hud-coin`) and the number, never the word "gold". The button's label says it in words.  |
| Trait tag        | `.hud-trait`                                | A set trait's line icon and name, in the ink of what it is on: an offer or an upgrade the player has.     |
| Set              | `.hud-set`                                  | A trait's icon and name, a pip per upgrade owned, and its bonuses, gold once in force.                    |
| Twist            | `.hud-twist-icon`                           | A rule twist's line icon before its name, in the name's ink, on its card and in the panel by the board.   |
| Card stock       | `.hud-cardstock`                            | Cream card with a printed rule: the shop's beer mats (`.hud-offer`) and fixture cards (`.hud-opponent`).  |
| Badge            | `.hud-badge`, brass with `.hud-badge-brass` | An enamel plate in small capitals: "Out" before the checkout route.                                       |
| List             | `.hud-select`                               | A sunken field with a list to pick from: the desktop build's resolution.                                  |
| Settings tab     | `.hud-settings-tab`                         | One of the settings' four pages, the open one in brass. The panel has one size, so the tabs stay put.     |
| Binding          | `.hud-binding`                              | A sunken plate with the key or button a control is on. It turns brass while it waits for another.         |
| Key cap          | `.hud-key`                                  | A cream key with a dark side: the key, or the gamepad's button, that does the same as a click.            |
| Gamepad prompts  | `.hud-prompts`                              | A dark strip at the bottom right with the buttons that work on every screen, while a gamepad is in use.   |
| Night            | `.hud-night-tier`                           | One of the three nights over the styles. The picked one is navy enamel with a white line inside.          |
| Portrait         | `.hud-portrait`                             | A character's picture in a thin brass frame.                                                              |
| Opponent's plate | `.hud-rival`                                | The opponent beside the leg, at the bottom left: a panel with their portrait, name and role.              |
| Banter           | `.hud-banter`                               | A strip of card over the plate, its corner pointing at the speaker, with one line in the UI face.         |
| Daily run        | `.hud-daily`                                | The title's quiet button for the daily run, with the date and the day's best in small under its name.     |
| Record book      | `.hud-book`                                 | A wide card of four pages with tabs (`.hud-book-tab`), the open one in brass. The page scrolls.           |
| Goal             | `.hud-goal`                                 | Something to earn: a padlock and a bar, or a brass rosette once it is done.                               |
| Style card       | `.hud-style`                                | A starting style on card stock: green ink for what it gives, claret for its price, a padlock if locked.   |
| Earned note      | `.hud-earned-note`                          | A small panel with a brass edge for what was just earned, beside the board, never over it.                |
| First-time hint  | `.hud-tip`                                  | The same panel with a sentence or two on something new, once ever and one at a time.                      |
| Lesson strip     | `.hud-lesson`                               | The lesson's line under the board, where a run has its help line. Its edge turns green when it went well. |
| Last word        | `.hud-last-word`                            | The opponent's portrait and closing line on the result card.                                              |

The screens combine them: the result card, the summary and the menus are `.hud-panel.hud-card`
boards with brass tacks; the league plate (`.hud-run`) is navy enamel with a brass rim; the
switches and the volume knob in the settings are drawn in brass. The turn panel says whose board is up, the player's in gold, once their upgrades make
it differ from the house's.

## The career's screens

The career away from the board (`src/ui/career/`, `career.css`) uses the same kit for a place to spend
hours in, so it is calmer than the screens over the board:

- **Three surfaces, and each means something.** Paper (`.hud-cardstock`) is what the player plans or owns:
  the week, the calendar, a letter, the account, a licence. Slate (`.hud-chalkboard`) is how things stand: a race, a
  ranking, a draw, a result. Everything else stands on the bare wood with hairlines, never in a box.
- **A month to a sheet.** The calendar is a paper month with a tab for each, and events are bars over their
  days. How a bar is filled says where the player stands with it, never its colour alone: full with a tick
  where they are in, an outline where they can enter, a dashed one where they could but not right now (too dear,
  or the days are taken), flat where it isn't for them, struck through once it is over. A major has a star, and is
  claret where the player isn't in it and can't be. Every event has its place, since no day has more than two. A
  day too narrow for a name has a shorter one, and all of it stands beside the sheet.
- **One way on.** A page has one brass button at most. Everything else is a line, a row or a brass link.
- **Tables before cards.** Numbers stand under each other, to the right. The player's own row is brass.
- **Green and claret** only say that something went up or down, and a sign or an arrow says it too.
- **What scrolls fades** at the edge there is more behind (`.career-fades`), and lists stop at whole rows.
- **No tutorial.** What a newcomer can't know stands as one quiet line where the question comes up, and goes
  once it is answered: the four steps to the tour until there has been a card, that a line of the week can be
  pressed in the first season, and what a list counts under its title.
- **Nothing happens behind the player's back.** What is entered by itself, what a trip or a pair of darts takes,
  and what couldn't be saved are all said on the page they belong to.
- **Faces** (`person-face.ts`) are put together from the cast's parts and the tour's (`portrait-tour.ts`).
  They come from the person's ID, name, country and age, and the same person always has the same face:
  - head, nose, eyes, mouth, brows, the group their hair is from, and the cut and colour of the shirt come
    from the ID by a code. Any two of 2401 IDs in a row differ in at least five of these eight, and so in at
    least three of the six that are not the shirt;
  - age brings everybody along their own way: grey, a beard, glasses, lines, and thinner hair that never comes
    back. Men whose hair goes have a beard or glasses by that same code instead;
  - a country only shifts how likely each colour of skin and hair is. No feature belongs to one, and every
    country has everybody;
  - the odd ones, wide eyes and a gap in the teeth, are rarer than one in fifteen;
  - on the two darkest skins what is drawn in the face has a thin edge a little lighter than the skin
    (`Look.glow`), or the ink is lost;
  - on dark skin nobody is dealt staring white eyes, a wide grin, gapped teeth or red lips, and a tan gets
    no staring eyes either (`withoutCaricature`). An ordinary smile with white teeth stays. The faces
    suggested to a new player follow this too, but every part can be picked on every skin;
  - the cast's hair was drawn for the heads that wear it. Everybody else has it fitted to theirs
    (`Look.fitted`, `portrait-fitted.ts`), and a wide mouth stays inside the head;
  - what is painted on the skin, such as stubble, ends at the head's outline (`portrait-outline.ts`), and a
    full beard or a big moustache leaves room for the mouth they have.

![A sheet of 128 faces](art-direction/faces.png)

_The field of a floor event (`career-faces`)._

## Reference screenshots

Taken from the test build at 1280×720 (`?scenario=<name>&seed=1`).

![The title: the painted name, the saved run chalked up, and the buttons](art-direction/title.png)

_The title (`menu-title`): the name as a painted sign over a brass rule, the saved run chalked on
a small board, Continue in brass and the rest quiet._

![A leg: the chalkboard, the visit, the economy and the turn over the board](art-direction/hud.png)

_A leg (`leg-hud`): the chalkboard scores, the visit with its chalk darts left and the checkout
route behind an "Out" badge, the economy on wood, the turn with its timer at the top, and the
opponent at the bottom left._

![The cast: twenty-four framed portraits with their names](art-direction/cast.png)

_The cast (`cast-gallery`): the twenty regulars and the four bosses, venue by venue, each boss last._

![Banter: a line on a strip of card over the opponent's portrait](art-direction/banter.png)

_Banter (`leg-banter`): Berta on the player's 180, clear of the board, the scores and the timer._

![A result card with the opponent's last word](art-direction/last-word.png)

_The last word (`leg-lost`): the winner's portrait and line on the result card._

![A callout over the board](art-direction/callout.png)

_A 180 (`leg-maximum`): the callout as a painted banner below the board's centre._

![The shop: beer mats on the counter, staples, upgrades and the buttons](art-direction/shop.png)

_The shop (`run-shop`): offers as beer mats with their rarity printed in ink and their set traits, a
sold offer stamped, the staples, the player's upgrades with their rarity edge and level, the sets
beside them, and Reroll and Continue with their key caps._

![The opponent cards: a striped claret band for the riskier, navy for the gentler](art-direction/opponents.png)

_The opponent cards (`run-choice`): fixture cards on card stock with the opponent's portrait, role
and a line about them, the riskier with a striped claret band, the gentler with navy, and the
reward stamped in brass._

![The pause menu](art-direction/pause.png)

_Pause (`run-paused`): the menu card over the dimmed leg, with the seed in a sunken field._

![The run's summary](art-direction/summary.png)

_The summary (`run-summary`): a lost run's title in the rival's blue, the table on wood._

![The settings panel open over a leg](art-direction/settings.png)

_The settings (`leg-hud`, gear pressed, on Controls): four pages under brass tabs, and every control with its key and its
gamepad button._
