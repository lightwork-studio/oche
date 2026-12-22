import { ID_PATTERN } from "./schema";

/**
 * The cast: every opponent the game can put at the oche, as data.
 *
 * A `Character` is who the opponent is: a name, a trade, a line for their card, a portrait and what
 * they say. How well they throw isn't here: the ladder (`ladder.ts`) puts a character on a leg and
 * gives them their average and checkout rate.
 *
 * **To add a character**, add an entry to `CAST` below. Its `look` picks the portrait's parts by
 * name (`ui/portrait.ts` draws them), so it needs no drawing unless it wants a part nobody has yet:
 * then add the part's name to its type here, and the type checker asks for its drawing. `loadCast`
 * checks the data when the game loads, and the tests check that no two characters share a
 * silhouette, an expression or a palette. The voice is described in docs/art-direction.md, under
 * "Writing tone".
 *
 * **IDs are forever.** Saves refer to an opponent by `id`, so a character can be renamed, redrawn
 * or rewritten freely, but its ID never changes and is never given to somebody else.
 */
export interface Character {
  /** In `ID_PATTERN` form. Saves, the ladder and the portrait refer to the character by it. */
  readonly id: string;
  /** What everybody calls them: one word that fits the scoreboard. */
  readonly name: string;
  /** Their place in the league, for example `The landlady`. */
  readonly role: string;
  /** One dry sentence about them, for their opponent card. */
  readonly about: string;
  readonly look: Look;
  readonly banter: Banter;
}

/**
 * The moments a character has something to say, all seen from their side of the oche:
 * - `goodVisit` and `bust`: their own good visit, and their own bust.
 * - `yourGoodVisit` and `yourBust`: the player's.
 * - `win` and `lose`: how the leg ended for them.
 */
export const BANTER_EVENTS = Object.freeze([
  "goodVisit",
  "bust",
  "yourGoodVisit",
  "yourBust",
  "win",
  "lose",
] as const);
export type BanterEvent = (typeof BANTER_EVENTS)[number];

/** What a character says, at least `CAST_LIMITS.lines` lines per moment. */
export type Banter = Readonly<Record<BanterEvent, readonly string[]>>;

/** How a character looks: which parts the portrait is put together from, and in which colours. */
export interface Look {
  /** Behind them: its colour, and the colour of the pattern on it. */
  readonly backdrop: { readonly pattern: Backdrop; readonly colour: string; readonly mark: string };
  readonly build: Build;
  readonly head: Head;
  /** Skin, and the same skin in shadow. */
  readonly skin: string;
  readonly shade: string;
  readonly hair: { readonly style: Hair; readonly colour: string };
  /** What they wear on the head, if anything. */
  readonly hat?: { readonly style: Hat; readonly colour: string; readonly trim: string };
  readonly brows: Brows;
  readonly eyes: Eyes;
  readonly nose: Nose;
  readonly mouth: Mouth;
  readonly beard?: { readonly style: Beard; readonly colour: string };
  readonly glasses?: Glasses;
  readonly outfit: { readonly style: Outfit; readonly colour: string; readonly trim: string };
  /** The one thing they are never seen without. */
  readonly prop?: Prop;
}

export type Backdrop = "rays" | "stripes" | "waves" | "peaks" | "moon" | "dots";
export type Build = "slim" | "broad" | "stout";
export type Head = "round" | "long" | "square" | "wide" | "pear" | "pointed";
export type Hair =
  | "bald"
  | "sides"
  | "quiff"
  | "beehive"
  | "crop"
  | "bun"
  | "braid"
  | "lank"
  | "mop"
  | "curls"
  | "swept"
  | "bob";
export type Hat =
  | "flat-cap"
  | "beanie"
  | "headscarf"
  | "captain"
  | "souwester"
  | "bobble"
  | "goggles"
  | "felt"
  | "earflaps";
export type Brows = "level" | "raised" | "stern" | "worried" | "cocked" | "bushy" | "soft";
export type Eyes = "dots" | "wide" | "narrow" | "closed" | "sleepy" | "wink" | "hooded";
export type Nose = "button" | "long" | "bulb" | "hook" | "broad";
export type Mouth = "smile" | "smirk" | "grin" | "gap" | "flat" | "hush" | "beam" | "wry";
export type Beard = "walrus" | "full" | "trim" | "great" | "wisp";
export type Glasses = "round" | "half-moon";
export type Outfit =
  | "waistcoat"
  | "bowling"
  | "blouse"
  | "jumper"
  | "shawl"
  | "uniform"
  | "oilskin"
  | "blazer"
  | "greatcoat"
  | "puffer"
  | "overalls"
  | "racer"
  | "rope"
  | "cardigan"
  | "vest";
export type Prop =
  | "cue"
  | "pencil"
  | "needle"
  | "lantern"
  | "headphones"
  | "whistle"
  | "pearls"
  | "ladle"
  | "spanner";

/** What a character's data has to keep to, so it fits the scoreboard, the card and the note. */
export const CAST_LIMITS = Object.freeze({
  /** The longest name, in characters: the scoreboard and the card show it on one line. */
  name: 9,
  role: 22,
  about: 50,
  /** The fewest lines per moment. */
  lines: 3,
  /** The longest line, in characters. */
  line: 62,
});

/** The cast, by ID, in the order the ladder meets them. */
export type Cast = ReadonlyMap<string, Character>;

/**
 * Checks `characters` and gives them by ID. Throws a `RangeError` naming every problem: an ID in
 * the wrong form or used twice, a name used twice, more than one word long or past its limit, a
 * role or an `about` past its limit, too few lines for a moment, a line that is too long, blank or
 * said twice, or a colour that isn't written as `#rrggbb`.
 */
export function loadCast(characters: readonly Character[]): Cast {
  const problems: string[] = [];
  const cast = new Map<string, Character>();
  const names = new Set<string>();
  const said = new Set<string>();
  const text = (what: string, value: string, max: number): void => {
    if (value.trim() === "" || value !== value.trim()) problems.push(`${what} is blank or padded`);
    if (value.length > max) problems.push(`${what} is over ${max} characters: ${value}`);
  };
  for (const c of characters) {
    if (!ID_PATTERN.test(c.id)) problems.push(`bad character ID: ${c.id}`);
    if (cast.has(c.id)) problems.push(`the character ${c.id} is listed twice`);
    cast.set(c.id, c);
    text(`${c.id}'s name`, c.name, CAST_LIMITS.name);
    if (/\s/.test(c.name)) problems.push(`${c.id}'s name is more than one word: ${c.name}`);
    if (names.has(c.name)) problems.push(`the name ${c.name} is used twice`);
    names.add(c.name);
    text(`${c.id}'s role`, c.role, CAST_LIMITS.role);
    text(`${c.id}'s about`, c.about, CAST_LIMITS.about);
    for (const event of BANTER_EVENTS) {
      const lines = c.banter[event];
      if (lines.length < CAST_LIMITS.lines) {
        problems.push(`${c.id} has ${lines.length} lines for ${event}, not ${CAST_LIMITS.lines}`);
      }
      for (const line of lines) {
        text(`${c.id}'s ${event} line`, line, CAST_LIMITS.line);
        if (said.has(line)) problems.push(`the line "${line}" is said twice`);
        said.add(line);
      }
    }
    for (const colour of coloursOf(c.look)) {
      if (!/^#[0-9a-f]{6}$/.test(colour)) problems.push(`${c.id} has a bad colour: ${colour}`);
    }
  }
  if (problems.length > 0) throw new RangeError(`the cast has problems: ${problems.join("; ")}`);
  return cast;
}

/** Every colour of a look. */
export function coloursOf(look: Look): readonly string[] {
  return [
    look.backdrop.colour,
    look.backdrop.mark,
    look.skin,
    look.shade,
    look.hair.colour,
    ...(look.hat === undefined ? [] : [look.hat.colour, look.hat.trim]),
    ...(look.beard === undefined ? [] : [look.beard.colour]),
    look.outfit.colour,
    look.outfit.trim,
  ];
}

export const CAST: Cast = loadCast([
  // The Back Room.
  {
    id: "regular",
    name: "Walt",
    role: "The regular",
    about: "Same stool since before there were stools.",
    look: {
      backdrop: { pattern: "rays", colour: "#c98a3c", mark: "#dba457" },
      build: "stout",
      head: "wide",
      skin: "#edbd97",
      shade: "#d39a75",
      hair: { style: "sides", colour: "#d8d2c4" },
      hat: { style: "flat-cap", colour: "#6d6a4f", trim: "#504e39" },
      brows: "soft",
      eyes: "dots",
      nose: "bulb",
      mouth: "smile",
      beard: { style: "walrus", colour: "#e4dfd2" },
      outfit: { style: "waistcoat", colour: "#7a3b32", trim: "#efe6d2" },
    },
    banter: {
      goodVisit: [
        "Ooh. Somebody write that down.",
        "Still got it. Wherever I left it.",
        "That one was for the stool.",
      ],
      bust: [
        "Sums were never my subject.",
        "I meant to do that. In about 1987.",
        "That's the trouble with counting backwards.",
      ],
      yourGoodVisit: [
        "Well, that's just showing off.",
        "Nobody told me you were good.",
        "I'd clap, but it's a long way to put my glass down.",
      ],
      yourBust: [
        "Happens to the best. Happens to me, too.",
        "Oh, that's gone the long way round.",
        "Never mind. The board forgives.",
      ],
      win: [
        "Right. Who's in my seat?",
        "Forty years I've waited to do that. Again.",
        "Good game. Mind the step on your way out.",
      ],
      lose: [
        "Go on, then. I was only keeping it warm.",
        "Beaten fair. I'll deny it by Tuesday.",
        "Tell them I had a bad knee.",
      ],
    },
  },
  {
    id: "pool-shark",
    name: "Frankie",
    role: "The pool shark",
    about: "Came in for the pool table. Took the pool table.",
    look: {
      backdrop: { pattern: "dots", colour: "#2f6b56", mark: "#3f8069" },
      build: "slim",
      head: "pointed",
      skin: "#b97a50",
      shade: "#98603c",
      hair: { style: "quiff", colour: "#2a1c22" },
      brows: "cocked",
      eyes: "wink",
      nose: "button",
      mouth: "smirk",
      outfit: { style: "bowling", colour: "#c9463f", trim: "#f3e4c4" },
      prop: "cue",
    },
    banter: {
      goodVisit: [
        "It's all angles, sweetheart.",
        "And I'm not even chalked up yet.",
        "Rack 'em. Sorry, force of habit.",
      ],
      bust: [
        "Scratch. That's a scratch, isn't it?",
        "In pool that would've been genius.",
        "Fine. I'll let you catch up.",
      ],
      yourGoodVisit: [
        "Hang on. Are you hustling me?",
        "Cute. Do it again with money on it.",
        "I saw that. I didn't like it, but I saw it.",
      ],
      yourBust: [
        "Wrong pocket, love.",
        "You had it. Then you had too much of it.",
        "I'd have called that one safe.",
      ],
      win: [
        "Pleasure doing business.",
        "Best of one. That's what we said.",
        "Never play a stranger near closing time.",
      ],
      lose: [
        "Double or nothing? No? Smart.",
        "Well, well. The shark got bit.",
        "Don't spend it all in one jukebox.",
      ],
    },
  },
  {
    id: "landlady",
    name: "Peg",
    role: "The landlady",
    about: "Her pub, her rules, her last crisps.",
    look: {
      backdrop: { pattern: "stripes", colour: "#7d3148", mark: "#8f4059" },
      build: "stout",
      head: "round",
      skin: "#f3cdb2",
      shade: "#dba888",
      hair: { style: "beehive", colour: "#b4532f" },
      brows: "stern",
      eyes: "hooded",
      nose: "button",
      mouth: "wry",
      glasses: "half-moon",
      outfit: { style: "blouse", colour: "#2f7f86", trim: "#f0d9a0" },
      prop: "pearls",
    },
    banter: {
      goodVisit: [
        "That's how we do it in this house.",
        "And I changed a barrel while I did it.",
        "Put that on the slate.",
      ],
      bust: [
        "Nobody saw that. That's an order.",
        "I'll be having a word with that board.",
        "That's coming out of somebody's wages.",
      ],
      yourGoodVisit: [
        "Lovely. You're still washing up.",
        "Not bad for someone with a tab.",
        "Careful. I decide when it's closing time.",
      ],
      yourBust: [
        "I've barred people for less.",
        "Eyes on the board, not the crisps.",
        "Oh, petal. No.",
      ],
      win: [
        "Time at the bar, please.",
        "House always wins. It's my house.",
        "Coat's on the hook. Off you pop.",
      ],
      lose: [
        "Fine. But you're not getting a free one.",
        "Out you go, then, before I change my mind.",
        "You'll do. Don't let it go to your head.",
      ],
    },
  },
  // The Harbour Bar.
  {
    id: "deckhand",
    name: "Bram",
    role: "The deckhand",
    about: "Ties a perfect knot. Mostly by accident.",
    look: {
      backdrop: { pattern: "waves", colour: "#3f86a8", mark: "#579bbb" },
      build: "broad",
      head: "square",
      skin: "#8a5a3c",
      shade: "#6f452c",
      hair: { style: "crop", colour: "#241914" },
      hat: { style: "beanie", colour: "#d9682f", trim: "#b8521f" },
      brows: "raised",
      eyes: "dots",
      nose: "button",
      mouth: "grin",
      outfit: { style: "jumper", colour: "#f0e6d0", trim: "#2f5672" },
    },
    banter: {
      goodVisit: [
        "Did you see that? Did everyone see that?",
        "I aimed for it and everything!",
        "Skipper's never going to believe me.",
      ],
      bust: [
        "Whoops. Was that a lot?",
        "Man overboard. It's me. I'm the man.",
        "I'll go and swab something.",
      ],
      yourGoodVisit: [
        "Oh, that was brilliant! Wait. Oh no.",
        "Can you teach me that? After?",
        "I'd salute, but I'd drop my darts.",
      ],
      yourBust: [
        "I do that all the time. It's fine!",
        "Unlucky! Is that rude? Unlucky, though.",
        "Bit too much rope on that one.",
      ],
      win: [
        "I won? Are you sure? Check again.",
        "Sorry! Good game! Sorry!",
        "I'm telling my mum about this one.",
      ],
      lose: [
        "Fair winds! I'll get the mop.",
        "Well, I had a lovely time.",
        "That's me sunk. Good throwing, though!",
      ],
    },
  },
  {
    id: "net-mender",
    name: "Nell",
    role: "The net mender",
    about: "Drops a stitch about once a decade.",
    look: {
      backdrop: { pattern: "stripes", colour: "#58735f", mark: "#698570" },
      build: "stout",
      head: "pear",
      skin: "#d9a47c",
      shade: "#bb845d",
      hair: { style: "bun", colour: "#b9b4ac" },
      hat: { style: "headscarf", colour: "#b23a48", trim: "#f1d8a8" },
      brows: "level",
      eyes: "narrow",
      nose: "hook",
      mouth: "flat",
      outfit: { style: "shawl", colour: "#3f4a63", trim: "#8d97ad" },
      prop: "needle",
    },
    banter: {
      goodVisit: [
        "In, over, through. Same as a net.",
        "Neat work, if I say so. I do.",
        "Tight as a herring mesh, that.",
      ],
      bust: [
        "Hm. I'll unpick that.",
        "There's a hole in my arithmetic.",
        "Dropped one. That's this decade done.",
      ],
      yourGoodVisit: [
        "Tidy. I look for the loose end, mind.",
        "Hm. You've done this before.",
        "Don't pull it too tight, now.",
      ],
      yourBust: [
        "That's come undone, hasn't it?",
        "More haste, more holes.",
        "I can mend nets. I can't mend that.",
      ],
      win: [
        "Caught you. Took no time at all.",
        "All tied off. Mind the hooks.",
        "They all swim in, sooner or later.",
      ],
      lose: [
        "Slipped the net, did you? Go on.",
        "Well. That's a knot I hadn't seen.",
        "I'll have that patched by morning.",
      ],
    },
  },
  {
    id: "ferry-captain",
    name: "Solveig",
    role: "The ferry captain",
    about: "Has never once been late. Ask her about it.",
    look: {
      backdrop: { pattern: "waves", colour: "#c8b27a", mark: "#d8c593" },
      build: "slim",
      head: "long",
      skin: "#f0c9a6",
      shade: "#d3a27c",
      hair: { style: "braid", colour: "#e2c46b" },
      hat: { style: "captain", colour: "#f4efe2", trim: "#1f2f45" },
      brows: "stern",
      eyes: "narrow",
      nose: "long",
      mouth: "wry",
      outfit: { style: "uniform", colour: "#24364f", trim: "#e0b552" },
    },
    banter: {
      goodVisit: ["On schedule.", "Docked. To the centimetre.", "That is what the timetable said."],
      bust: [
        "A minor delay. We apologise.",
        "This has been noted in the log.",
        "Due to operating conditions. Next.",
      ],
      yourGoodVisit: [
        "You may board. For now.",
        "Hm. Ahead of schedule. Suspicious.",
        "Smooth crossing. It will not last.",
      ],
      yourBust: [
        "You have missed the boat.",
        "The next sailing is in three darts.",
        "Please keep behind the yellow line.",
      ],
      win: [
        "All ashore. This service ends here.",
        "Arrived on time. You did not.",
        "Thank you for travelling with us.",
      ],
      lose: [
        "First delay in nineteen years.",
        "The bridge is yours. Touch nothing.",
        "I will need this in writing.",
      ],
    },
  },
  {
    id: "tide-caller",
    name: "Osric",
    role: "The tide caller",
    about: "Shouts at the sea twice a day. It listens.",
    look: {
      backdrop: { pattern: "moon", colour: "#2b4d63", mark: "#e6dcb6" },
      build: "broad",
      head: "round",
      skin: "#e0a988",
      shade: "#c28766",
      hair: { style: "bald", colour: "#8d969c" },
      hat: { style: "souwester", colour: "#e6b52f", trim: "#bd8d17" },
      brows: "raised",
      eyes: "closed",
      nose: "bulb",
      mouth: "beam",
      beard: { style: "great", colour: "#a9b2b5" },
      outfit: { style: "oilskin", colour: "#e6b52f", trim: "#8b6513" },
    },
    banter: {
      goodVisit: [
        "The tide is in, my friend!",
        "The moon likes me tonight.",
        "Hear that? That's a big one landing.",
      ],
      bust: [
        "And out she goes again.",
        "Washed up. Quite literally.",
        "The sea gives. The sea miscounts.",
      ],
      yourGoodVisit: [
        "A swell! I felt it in my beard.",
        "High water for you. It turns, though.",
        "The gulls will talk of that one.",
      ],
      yourBust: [
        "Low tide. We've all stood in the mud.",
        "I called that. I call everything.",
        "The ebb takes us all, and your score.",
      ],
      win: [
        "As it was foretold. By me. Loudly.",
        "And that is high tide.",
        "Time and I wait for no one.",
      ],
      lose: [
        "Then the sea has chosen. Rude of it.",
        "I'll shout at it in the morning.",
        "Go. The current is with you.",
      ],
    },
  },
  {
    id: "harbourmaster",
    name: "Desmond",
    role: "The harbourmaster",
    about: "Will need that in triplicate, please.",
    look: {
      backdrop: { pattern: "dots", colour: "#a9553c", mark: "#bb6a50" },
      build: "stout",
      head: "wide",
      skin: "#6f452f",
      shade: "#573321",
      hair: { style: "sides", colour: "#cfc9bd" },
      brows: "level",
      eyes: "hooded",
      nose: "long",
      mouth: "flat",
      beard: { style: "trim", colour: "#cfc9bd" },
      glasses: "round",
      outfit: { style: "blazer", colour: "#2c5a4c", trim: "#e9dfc6" },
      prop: "pencil",
    },
    banter: {
      goodVisit: [
        "Approved. Stamped. Filed.",
        "All in accordance with section nine.",
        "I believe that is called efficiency.",
      ],
      bust: [
        "That will need an incident report.",
        "I shall be appealing that.",
        "Clerical error. Entirely clerical.",
      ],
      yourGoodVisit: [
        "Do you have a permit for that?",
        "I'll allow it. Reluctantly.",
        "Noted. In pencil.",
      ],
      yourBust: [
        "Application denied.",
        "You've filled that in wrong.",
        "Please return to the back of the queue.",
      ],
      win: [
        "Case closed. Do take a leaflet.",
        "Your mooring has expired.",
        "Everything in order. Good evening.",
      ],
      lose: [
        "Sign here. And here. Well played.",
        "Your papers appear to be in order.",
        "There's no form for this. I'll make one.",
      ],
    },
  },
  {
    id: "lamp-keeper",
    name: "Wick",
    role: "The lamp keeper",
    about: "Up all night. Every night. It's the job.",
    look: {
      backdrop: { pattern: "rays", colour: "#33304d", mark: "#4a4668" },
      build: "slim",
      head: "long",
      skin: "#d8c2b0",
      shade: "#b59d8c",
      hair: { style: "lank", colour: "#5d5a66" },
      brows: "worried",
      eyes: "sleepy",
      nose: "hook",
      mouth: "flat",
      beard: { style: "wisp", colour: "#5d5a66" },
      outfit: { style: "greatcoat", colour: "#4b5a52", trim: "#c9a24d" },
      prop: "lantern",
    },
    banter: {
      goodVisit: [
        "Every so often, a light comes on.",
        "I see well in the dark. It's a perk.",
        "One long flash. That means good.",
      ],
      bust: [
        "And out goes the lamp.",
        "Ran aground. I should know better.",
        "It's fine. I'm used to the dark.",
      ],
      yourGoodVisit: [
        "Bright. Hurts a bit.",
        "I could have seen that from the rocks.",
        "Somebody trimmed their wick.",
      ],
      yourBust: [
        "I did put a light there to warn you.",
        "Rocks. They're always where they were.",
        "You blinked. I never blink.",
      ],
      win: [
        "Lights out.",
        "Best night I've had since the fog.",
        "Careful going home. It's dark. I checked.",
      ],
      lose: [
        "You're the first visitor since March.",
        "Oh well. Two hundred stairs to think it over.",
        "Take the lamp. No, leave the lamp.",
      ],
    },
  },
  // The Ski Lodge.
  {
    id: "lift-attendant",
    name: "Milo",
    role: "The lift attendant",
    about: "Has said 'mind the bar' nine million times.",
    look: {
      backdrop: { pattern: "peaks", colour: "#8fb8c9", mark: "#e7f0f0" },
      build: "slim",
      head: "round",
      skin: "#c98f63",
      shade: "#a97148",
      hair: { style: "mop", colour: "#5a3420" },
      hat: { style: "bobble", colour: "#6c4a94", trim: "#e8c24e" },
      brows: "soft",
      eyes: "sleepy",
      nose: "button",
      mouth: "wry",
      outfit: { style: "puffer", colour: "#e0702f", trim: "#b75420" },
      prop: "headphones",
    },
    banter: {
      goodVisit: ["Oh. Nice. Anyway.", "Going up.", "That's my exercise for the season."],
      bust: [
        "Lift's stopped. Give it a minute.",
        "Whatever. I'm on my break.",
        "It does that. Kick it.",
      ],
      yourGoodVisit: [
        "I took a headphone off for that.",
        "Okay. Okay. That was decent.",
        "Express lane, is it?",
      ],
      yourBust: ["Mind the bar.", "Please remain seated.", "And that's the end of the lift."],
      win: [
        "Last chair down's at ten. Wave if you fall.",
        "Huh. Didn't know I was trying.",
        "Exit's on the left. And down a bit.",
      ],
      lose: [
        "Ticket's valid. Up you go.",
        "Cool. Can I sit down now?",
        "Good for you. Mind the bar.",
      ],
    },
  },
  {
    id: "piste-basher",
    name: "Berta",
    role: "The piste basher",
    about: "Drives nine tonnes of snowplough. Loudly.",
    look: {
      backdrop: { pattern: "stripes", colour: "#d9a52e", mark: "#c08d1c" },
      build: "broad",
      head: "square",
      skin: "#f2bf9f",
      shade: "#d89a78",
      hair: { style: "curls", colour: "#a33a22" },
      hat: { style: "goggles", colour: "#2d3a44", trim: "#5fb4c8" },
      brows: "bushy",
      eyes: "wide",
      nose: "bulb",
      mouth: "gap",
      outfit: { style: "overalls", colour: "#3a4f8a", trim: "#e9d8b0" },
      prop: "spanner",
    },
    banter: {
      goodVisit: [
        "FLATTENED IT!",
        "HAH! Full throttle, no brakes!",
        "WHAT? I can't hear you over my darts!",
      ],
      bust: [
        "OOPS! Went through the fence!",
        "She pulls to the left! So do I!",
        "BACKING UP! Beep! Beep! Beep!",
      ],
      yourGoodVisit: [
        "YES! Oh, hang on. NO!",
        "Some engine you've got on that arm!",
        "I'll just plough straight over that!",
      ],
      yourBust: ["TIMBER!", "Stalled it! Try more choke!", "I heard that crunch from over HERE!"],
      win: [
        "ROAD'S CLEAR! Next!",
        "Bring a bigger shovel next time!",
        "You're under there somewhere! Good game!",
      ],
      lose: [
        "HAH! Somebody call ME a tow truck!",
        "Buried! ME! I love it!",
        "Good arm! Can it drive?",
      ],
    },
  },
  {
    id: "ski-instructor",
    name: "Florian",
    role: "The ski instructor",
    about: "Will correct your stance. You didn't ask.",
    look: {
      backdrop: { pattern: "peaks", colour: "#d98a7a", mark: "#f6e3d3" },
      build: "broad",
      head: "pointed",
      skin: "#d99a64",
      shade: "#b97a47",
      hair: { style: "swept", colour: "#f0d27a" },
      brows: "cocked",
      eyes: "dots",
      nose: "long",
      mouth: "grin",
      outfit: { style: "racer", colour: "#c72f3a", trim: "#f7f1e3" },
      prop: "whistle",
    },
    banter: {
      goodVisit: [
        "You see? Bend the knees.",
        "Beautiful. The dart also.",
        "I will do it slower, so you can learn.",
      ],
      bust: [
        "I was showing you what not to do.",
        "The board was not ready for me.",
        "A small wobble. Very advanced.",
      ],
      yourGoodVisit: [
        "Excellent! I must be a great teacher.",
        "Good. Now with style.",
        "I would give that a six. Out of six? No.",
      ],
      yourBust: [
        "Too much weight on the back foot.",
        "Snowplough! Snowplough! No. Too late.",
        "Again, from the nursery slope.",
      ],
      win: [
        "Lesson one is over. That was lesson one.",
        "You were second. That is nearly a medal.",
        "Private lessons are by appointment.",
      ],
      lose: [
        "The student passes. I cry a little.",
        "I let go of the rope. You can ski.",
        "Tell no one. My hair has a reputation.",
      ],
    },
  },
  {
    id: "mountain-guide",
    name: "Ilse",
    role: "The mountain guide",
    about: "Calls a blizzard 'a bit fresh'.",
    look: {
      backdrop: { pattern: "peaks", colour: "#4f6f9b", mark: "#c9d6e4" },
      build: "slim",
      head: "square",
      skin: "#a86a45",
      shade: "#8a5233",
      hair: { style: "bob", colour: "#3a2a24" },
      hat: { style: "felt", colour: "#3f5f3d", trim: "#c33b2f" },
      brows: "level",
      eyes: "closed",
      nose: "hook",
      mouth: "smile",
      outfit: { style: "rope", colour: "#a68a5b", trim: "#d9482f" },
    },
    banter: {
      goodVisit: [
        "Not a bad foothold.",
        "Slowly, slowly. And there we are.",
        "The view is quite nice from here.",
      ],
      bust: [
        "A small slip. Four hundred metres, maybe.",
        "Hm. We go around.",
        "That was a bit fresh.",
      ],
      yourGoodVisit: [
        "You climb well. Did you pack lunch?",
        "Good. Don't look down.",
        "So. It has some teeth, this one.",
      ],
      yourBust: [
        "That is why we wear the rope.",
        "The summit was the other way.",
        "Loose stones. I did mention them.",
      ],
      win: [
        "We turn back here. No shame in it.",
        "The mountain says not today.",
        "I will carry your bag down.",
      ],
      lose: [
        "You go on. I know the way back.",
        "Now you are the guide. Good luck.",
        "A fair climb. Close the gate behind you.",
      ],
    },
  },
  {
    id: "lodge-keeper",
    name: "Anselm",
    role: "The lodge keeper",
    about: "There's soup. There is always soup.",
    look: {
      backdrop: { pattern: "rays", colour: "#8a5a34", mark: "#9e6d44" },
      build: "broad",
      head: "wide",
      skin: "#e6b08c",
      shade: "#c88f6a",
      hair: { style: "mop", colour: "#4a2c1b" },
      brows: "raised",
      eyes: "dots",
      nose: "broad",
      mouth: "smile",
      beard: { style: "full", colour: "#5c3822" },
      outfit: { style: "cardigan", colour: "#4e6b45", trim: "#e7d7b1" },
      prop: "ladle",
    },
    banter: {
      goodVisit: [
        "Warms you right through, doesn't it?",
        "The secret is a low heat.",
        "That's a proper ladleful.",
      ],
      bust: [
        "Boiled over. My fault.",
        "Too much salt. It happens.",
        "Ah. That's gone in the fire.",
      ],
      yourGoodVisit: [
        "Lovely! You'll be wanting seconds.",
        "Somebody's had their breakfast.",
        "You'd better take your boots off and stay.",
      ],
      yourBust: ["Oh dear. Bread?", "Sit down. Have soup. Try again.", "Snowed in, are we?"],
      win: [
        "Your bed's made up. No rush.",
        "You're not going out in that. Or on.",
        "Nobody leaves my lodge in a hurry.",
      ],
      lose: [
        "I'll wrap you some for the road.",
        "Well done. Shut the door, it's freezing.",
        "You've earned the chair by the fire.",
      ],
    },
  },
  {
    id: "avalanche-warden",
    name: "Odile",
    role: "The avalanche warden",
    about: "Please don't clap. Seriously. Please.",
    look: {
      backdrop: { pattern: "moon", colour: "#6f7fa8", mark: "#eef0ea" },
      build: "stout",
      head: "pear",
      skin: "#f1d3bd",
      shade: "#d3ab90",
      hair: { style: "braid", colour: "#1f2230" },
      hat: { style: "earflaps", colour: "#8a4b3a", trim: "#f0e3cc" },
      brows: "worried",
      eyes: "wide",
      nose: "button",
      mouth: "hush",
      outfit: { style: "vest", colour: "#e2d23a", trim: "#d45a2a" },
      prop: "whistle",
    },
    banter: {
      goodVisit: ["Yes! Sorry. Yes. Quietly.", "Soft landing. The best kind.", "(tiny fist pump)"],
      bust: [
        "Nobody move. Nobody say a word.",
        "I felt that one in the roof.",
        "Shh. Let it settle.",
      ],
      yourGoodVisit: [
        "Lovely. Could you do it more quietly?",
        "Please don't let them cheer.",
        "That was very good and very loud.",
      ],
      yourBust: [
        "Shh. It's all right. Shh.",
        "And that's how it starts.",
        "Slow breaths. The snow can hear you.",
      ],
      win: [
        "The pass is closed. Sorry. Shh.",
        "I win. Please, no applause.",
        "Everybody out. On tiptoe.",
      ],
      lose: [
        "Congratulations. (whispered)",
        "You may cheer. In the valley.",
        "Go safely. And on your toes.",
      ],
    },
  },
]);

/** The character with `id`, or null when the cast has none. */
export function findCharacter(id: string | undefined): Character | null {
  return (id === undefined ? undefined : CAST.get(id)) ?? null;
}

/** The character with `id`. Throws a `RangeError` when the cast has none. */
export function characterOf(id: string): Character {
  const found = CAST.get(id);
  if (found === undefined) throw new RangeError(`the cast has no character ${id}`);
  return found;
}
