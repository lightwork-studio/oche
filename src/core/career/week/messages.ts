import { type Called, INVENTED } from "../names/show";
import { planOf } from "../tour/calendar";
import type { EventId, EventPlan } from "../tour/types";
import type { Career, Message, MessageCause, MessageView } from "../types";
import { personOf } from "../world/find";
import { goalText } from "./sponsors";

/**
 * The inbox. A message holds only what happened (`MessageCause`), and says it in the words below, so
 * it can never claim anything that didn't.
 */

/**
 * How many are kept. Those that still wait for an answer always are, and so is the question about the
 * opens (`opensAskedFor`).
 */
export const KEPT_MESSAGES = 40;

export type Choice = MessageView["choices"][number];

const SCHOOL: readonly Choice[] = [
  { id: "go", label: "Pack a bag" },
  { id: "stay", label: "Not this year" },
];
const INVITATION: readonly Choice[] = [
  { id: "go", label: "I'll be there" },
  { id: "stay", label: "Not this time" },
];
const OPENS: readonly Choice[] = [
  { id: "go", label: "Put me down" },
  { id: "later", label: "Not yet" },
];
const OFFER: readonly Choice[] = [
  { id: "sign", label: "Sign it" },
  { id: "decline", label: "No, thanks" },
];
const CARD: readonly Choice[] = [
  { id: "tour", label: "Put me down for everything" },
  { id: "mine", label: "I'll pick my own events" },
];
const JOB: readonly Choice[] = [
  { id: "leave", label: "Hand in the keys" },
  { id: "keep", label: "Keep the job" },
];

/** What a message asks, or nothing. */
export function choicesOf(career: Career, cause: MessageCause): readonly Choice[] {
  switch (cause.type) {
    case "invitation":
      return INVITATION;
    case "school":
      return SCHOOL;
    case "opens-ready":
      return OPENS;
    case "sponsor-offer":
      return OFFER;
    case "card-won":
      return CARD;
    case "job":
      return JOB;
    case "short-of-money":
      return [...waysToEarn(career), { id: "skip", label: "Then it goes on without me" }];
    case "in-debt":
      return [...waysToEarn(career), { id: "skip", label: "I'll manage" }];
    default:
      return [];
  }
}

/** Days at work a week that the inbox talks the player into. It leaves them time to train and to rest. */
const MOST_WORK = 3;

/** What somebody short of money can do about it. Those who have given up their job get it back. */
function waysToEarn({ belongings, plan }: Career): readonly Choice[] {
  if (!belongings.job) return [{ id: "job", label: "Ask for the job back" }];
  return plan.standing.filter((a) => a.do === "work").length < MOST_WORK
    ? [{ id: "work", label: "Work one more day a week" }]
    : [];
}

const ASKING: ReadonlySet<MessageCause["type"]> = new Set<MessageCause["type"]>([
  "invitation",
  "school",
  "opens-ready",
  "sponsor-offer",
  "card-won",
  "job",
  "short-of-money",
  "in-debt",
]);

/** Whether a message wants an answer and hasn't got one. */
export function isOpen({ cause, answer }: Message): boolean {
  return answer === null && ASKING.has(cause.type);
}

/** The oldest message that waits for an answer. */
export function openQuestion({ messages }: Career): Message | null {
  return messages.find(isOpen) ?? null;
}

/**
 * The season whose opens this message asks about, or null if it asks about something else. In December
 * that is the next one. Nobody is asked twice for one season, so it has to stay until that is over.
 */
export function opensAskedFor({ cause }: Message): number | null {
  return cause.type === "opens-ready" ? planOf(cause.event).season : null;
}

/** The career with one more message in its inbox. */
export function tell(career: Career, cause: MessageCause): Career {
  const { world, nextMessage } = career;
  const message: Message = {
    id: nextMessage,
    season: world.season,
    week: world.week,
    cause,
    read: false,
    answer: null,
  };
  const all = [...career.messages, message];
  let extra = all.length - KEPT_MESSAGES;
  const messages = all.filter((m) => {
    if (extra <= 0 || isOpen(m) || (opensAskedFor(m) ?? 0) >= world.season) return true;
    extra--;
    return false;
  });
  return { ...career, messages, nextMessage: nextMessage + 1 };
}

const asksForJob = (m: Message): boolean => m.cause.type === "job" && isOpen(m);

/** Asks whether the job is still needed, while there is one and nobody waits for that answer already. */
export function askForJob(career: Career, why: "card" | "money"): Career {
  const { belongings, messages } = career;
  if (!belongings.job || messages.some(asksForJob)) return career;
  return tell(career, { type: "job", why });
}

/** The career without a job, and without the question about it. */
export function withoutJob(career: Career): Career {
  return {
    ...career,
    belongings: { ...career.belongings, job: false },
    messages: career.messages.filter((m) => !asksForJob(m)),
  };
}

export function pounds(amount: number): string {
  return `£${String(Math.round(amount)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
}

const CIRCUIT = "The Grand Circuit";
const MOTHER = "Your mother";

/** What a message says, with people and events under the names that `called` has for them. */
export function viewMessage(
  career: Career,
  { cause }: Message,
  called: Called = INVENTED,
): MessageView {
  return { ...wordsFor(career, cause, called), choices: choicesOf(career, cause) };
}

function wordsFor(
  career: Career,
  cause: MessageCause,
  called: Called,
): Omit<MessageView, "choices"> {
  const eventOf = (id: EventId): EventPlan => called.event(planOf(id));
  switch (cause.type) {
    case "welcome":
      return {
        from: "The landlord",
        title: "Your name is on the board",
        text: "You're in the pub team. Second from the bottom, but in chalk like everybody else. Bring your own darts.",
      };
    case "draw": {
      const opponent = personOf(career.world, cause.opponent);
      const { first, last } = called.person(opponent, career.world);
      return {
        from: "The draw",
        title: eventOf(cause.event).name,
        text: `${cause.round}: you play ${first} ${last}.`,
      };
    }
    case "invitation": {
      const { name, week } = eventOf(cause.event);
      return {
        from: CIRCUIT,
        title: name,
        text: `You have a place in it, week ${week}. We pay the train and the hotel. We don't pay for the bar.`,
      };
    }
    case "school-ahead":
      return {
        from: called.school,
        title: "January comes round again",
        text: `Entry, train and a week in a hotel: ${pounds(cause.cost)}. Bring it, or bring excuses.`,
      };
    case "school":
      return {
        from: called.school,
        title: "The doors open in January",
        text: "Everybody in the hall thinks one of the cards is theirs. Most of them are wrong. Are you coming?",
      };
    case "opens-ready": {
      const { name, week } = eventOf(cause.event);
      return {
        from: "The landlord",
        title: "They play darts elsewhere, too",
        text: `${name}, week ${week}. The way you throw now, you could win a match there. You could also be home by noon. Shall I put you down for the opens?`,
      };
    }
    case "short-of-money":
      return {
        from: "The bank",
        title: eventOf(cause.event).name,
        text: `Going costs ${pounds(cause.cost)}. You have ${pounds(cause.account)}. We only do the sums.`,
      };
    case "in-debt":
      return {
        from: "The bank",
        title: "A word about your account",
        text: `There is nothing in it, and you owe ${pounds(cause.debt)}. We take it from whatever comes in next.`,
      };
    case "card-won":
      return {
        from: CIRCUIT,
        title: "Your Circuit Card",
        text: `It's good until the end of season ${cause.until}. You start on £0, like everybody once did. Shall we put you down for the events?`,
      };
    case "card-kept":
      return {
        from: CIRCUIT,
        title: "You keep your card",
        text:
          cause.place === null
            ? `It's good until the end of season ${cause.until}.`
            : `Number ${cause.place} in the world is enough. See you next season.`,
      };
    case "card-lost":
      return {
        from: CIRCUIT,
        title: "Your card has run out",
        text: `${
          cause.place === null ? "It took" : `You finished number ${cause.place}, and it took`
        } the top 64 to keep it. ${called.theSchool.replace(/^t/, "T")} is in January. You know the way.`,
      };
    case "ranking-mark":
      return cause.mark === 1
        ? { from: MOTHER, title: "Number one", text: "I've told the whole street. They knew." }
        : {
            from: CIRCUIT,
            title: `Into the top ${cause.mark}`,
            text: `You are number ${cause.place} in the world. Somebody else isn't any more.`,
          };
    case "title":
      return {
        from: MOTHER,
        title: `You won ${withinSentence(eventOf(cause.event).name)}`,
        text: "I saw the result. Are you eating properly?",
      };
    case "sponsor-offer": {
      const { sponsor, monthly, goal, bonus, runs } = cause.offer;
      return {
        from: sponsor,
        title: "Room on your shirt?",
        text: `${pounds(monthly)} a month for ${runs} weeks, and ${pounds(bonus)} on top if you ${goalText(goal)}.`,
      };
    }
    case "sponsor-goal":
      return {
        from: cause.sponsor,
        title: "You did what we asked",
        text: `${pounds(cause.bonus)}, as agreed. The shirt looks good on you.`,
      };
    case "sponsor-over":
      return {
        from: cause.sponsor,
        title: "The contract is up",
        text: cause.reached
          ? "It was a pleasure. Keep the shirts."
          : "We had hoped for more. Keep the shirts anyway.",
      };
    case "job":
      return {
        from: "Your boss",
        title: "A word, if you have a minute",
        text:
          cause.why === "card"
            ? "A professional, I hear. You can't do that and the early shift. What will it be?"
            : "You don't look like somebody who needs the shift any more. Do you still want it?",
      };
    case "gave-up":
      return { title: "About the money", ...GAVE_UP[cause.what] };
    case "lapsed": {
      const names = cause.events.map((id) => withinSentence(eventOf(id).name));
      const more =
        names.length > 2
          ? ` and ${names.length - 1} more`
          : names.length === 2
            ? ` and ${names[1]}`
            : "";
      const back = cause.refund === 0 ? "" : ` ${pounds(cause.refund)} of yours comes back.`;
      return {
        from: "The entries desk",
        title: "We've crossed you off",
        text: `You can't play ${names[0] ?? "that"}${more} any more: other rules, other lists.${back}`,
      };
    }
    case "first-180":
      return {
        from: "The landlord",
        title: "One hundred and eighty",
        text: "Your first in a match. I've written it on the wall, in biro, so it stays.",
      };
    case "season-over": {
      const line = career.history.find((h) => h.season === cause.season);
      return {
        from: "The almanac",
        title: `Season ${cause.season}`,
        text:
          line === undefined
            ? "It's over. The next one starts on Monday."
            : `Won ${line.won}, lost ${line.lost}, average ${line.average.toFixed(1)}. The next one starts on Monday.`,
      };
    }
  }
}

const GAVE_UP = Object.freeze({
  coach: {
    from: "Your coach",
    text: "I like you, but I don't work for thanks. Ring me when things look up.",
  },
  room: { from: "Your landlady", text: "No rent, no room. Your board is by the door." },
  physio: {
    from: "Your physio",
    text: "Your shoulder is fine. Your account isn't. Until next time.",
  },
});

/** "The Open Draw" in the middle of a sentence. */
function withinSentence(name: string): string {
  return name.startsWith("The ") ? `the ${name.slice(4)}` : name;
}
