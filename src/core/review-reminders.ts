import { dayOfWeek, isoAt, shiftDay, torontoDay } from "./calendar";
import { CHECK_IN_PROMPT_IDS } from "./check-in-prompt";
import { closePeriodOf, closingQuestion, periodRange } from "./period-close";
import { restPeriodOn, type RestPeriod } from "./rest-mode";
import { isoWeekOf } from "./weekly-review";

// The ids follow the Check-in prompt's, the last ids any other notification takes.
const ID_BASE = Math.max(...CHECK_IN_PROMPT_IDS) + 1;

/** Tonight and the next seven evenings each keep one id, so every re-plan replaces them all. */
const EVENINGS = 8;

export const REVIEW_REMINDER_IDS: readonly number[] = Array.from(
  { length: EVENINGS },
  (_, slot) => ID_BASE + slot,
);

// Close the day opens on Today from 5 PM; by 9 PM most of the day's events have passed.
const REMINDER_MINUTES = 21 * 60;

const SUNDAY = 0;

// Largest first: when several fall on one evening, the first one due is the notification.
export const REVIEW_KINDS = ["year", "quarter", "week", "day"] as const;

export type ReviewKind = (typeof REVIEW_KINDS)[number];

interface Review {
  title: string;
  body: string;
  /** The period's id: a Reflection's `period`, or the Day for Close the day. */
  period: (day: string) => string;
  isDue: (day: string) => boolean;
}

const lastSundayOfQuarter = (day: string) => {
  const last = periodRange("quarter", closePeriodOf("quarter", day)).to;

  return shiftDay(last, -dayOfWeek(last));
};

const REVIEWS: Record<ReviewKind, Review> = {
  year: {
    title: "Close the year",
    body: closingQuestion("year"),
    period: (day) => closePeriodOf("year", day),
    isDue: (day) => day.endsWith("-12-31"),
  },
  quarter: {
    title: "Close the quarter",
    body: closingQuestion("quarter"),
    period: (day) => closePeriodOf("quarter", day),
    isDue: (day) => day === lastSundayOfQuarter(day),
  },
  week: {
    title: "Weekly retro",
    body: "Write this week's retro.",
    period: isoWeekOf,
    isDue: (day) => dayOfWeek(day) === SUNDAY,
  },
  day: {
    title: "Close the day",
    body: "Review today's calendar events.",
    period: (day) => day,
    isDue: () => true,
  },
};

/** One evening's notification: the largest review due, naming the smaller ones still open. */
export interface ReviewReminder {
  id: number;
  at: string;
  title: string;
  body: string;
  /** The review a tap opens, for the period it covers. */
  review: ReviewKind;
  period: string;
}

/** The ids of every period whose review a reminder on `day` could ask for: the Day, its week, quarter and year. */
export const reviewPeriodsOf = (day: string) =>
  REVIEW_KINDS.map((kind) => REVIEWS[kind].period(day));

interface PlanInput {
  /** Period ids already reviewed, from `/api/review-status`. */
  done: readonly string[];
  restPeriods: RestPeriod[];
  now: Date;
}

/** The evening's reminder as a list: empty when every review due that evening is done. */
function eveningReminders(id: number, day: string, done: readonly string[]): ReviewReminder[] {
  const [review, ...rest] = REVIEW_KINDS.filter(
    (kind) => REVIEWS[kind].isDue(day) && !done.includes(REVIEWS[kind].period(day)),
  );

  if (review === undefined) return [];

  const { title, body, period } = REVIEWS[review];
  const then = rest.map((kind) => REVIEWS[kind].title).join(" · ");

  const reminder = {
    id,
    at: isoAt(day, REMINDER_MINUTES),
    title,
    body: then === "" ? body : `${body} Then: ${then}.`,
    review,
    period: period(day),
  };

  return [reminder];
}

/** Tonight's reminder and the next seven evenings', skipping reviewed periods, Rest mode Days and times passed. */
export function reviewReminderPlan({ done, restPeriods, now }: PlanInput): ReviewReminder[] {
  const today = torontoDay(now);

  return REVIEW_REMINDER_IDS.flatMap((id, slot) => {
    const day = shiftDay(today, slot);
    const passed = Date.parse(isoAt(day, REMINDER_MINUTES)) <= now.getTime();

    return passed || restPeriodOn(restPeriods, day) !== null ? [] : eveningReminders(id, day, done);
  });
}
