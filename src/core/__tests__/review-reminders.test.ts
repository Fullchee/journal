import assert from "node:assert/strict";
import { isoAt } from "@/core/calendar";
import { CHECK_IN_PROMPT_IDS } from "@/core/check-in-prompt";
import { closingQuestion } from "@/core/period-close";
import { REVIEW_REMINDER_IDS, reviewPeriodsOf, reviewReminderPlan } from "@/core/review-reminders";

// 2026-12-10 is a Thursday; the Sunday after it is 2026-12-13.
const THURSDAY = "2026-12-10";
const SUNDAY = "2026-12-13";
const NINE_PM = 21 * 60;

const at = (day: string, hour: number) => new Date(isoAt(day, hour * 60));

const plan = (over: Partial<Parameters<typeof reviewReminderPlan>[0]> = {}) =>
  reviewReminderPlan({ done: [], restPeriods: [], now: at(THURSDAY, 9), ...over });

const onDay = (reminders: ReturnType<typeof plan>, day: string) =>
  reminders.find((reminder) => reminder.at === isoAt(day, NINE_PM));

test("a morning plans Close the day at 9 PM tonight and on the next seven evenings", () => {
  const reminders = plan();

  assert.equal(reminders.length, 8);
  assert.deepEqual(reminders[0], {
    id: REVIEW_REMINDER_IDS[0],
    at: isoAt(THURSDAY, NINE_PM),
    title: "Close the day",
    body: "Review today's calendar events.",
    review: "day",
    period: THURSDAY,
  });
});

test("the ids never clash with the Check-in prompt's", () => {
  assert.ok(REVIEW_REMINDER_IDS.every((id) => !CHECK_IN_PROMPT_IDS.includes(id)));
});

test("Sunday asks for the Weekly retro of the week ending, then Close the day", () => {
  assert.deepEqual(onDay(plan(), SUNDAY), {
    id: REVIEW_REMINDER_IDS[3],
    at: isoAt(SUNDAY, NINE_PM),
    title: "Weekly retro",
    body: "Write this week's retro. Then: Close the day.",
    review: "week",
    period: "2026-W50",
  });
});

test("after 9 PM tonight's reminder is gone", () => {
  const reminders = plan({ now: at(THURSDAY, 22) });

  assert.equal(reminders.length, 7);
  assert.equal(onDay(reminders, THURSDAY), undefined);
});

test("a reviewed Day gets no reminder, and a written retro leaves Sunday with Close the day", () => {
  const reminders = plan({ done: [THURSDAY, "2026-W50"] });

  assert.equal(onDay(reminders, THURSDAY), undefined);
  assert.equal(onDay(reminders, SUNDAY)?.title, "Close the day");
});

test("Rest mode Days get no reminder", () => {
  const reminders = plan({ restPeriods: [{ start: "2026-12-11", end: "2026-12-12" }] });

  assert.equal(reminders.length, 6);
  assert.equal(onDay(reminders, "2026-12-11"), undefined);
});

test("the quarter's last Sunday asks for Close the quarter first", () => {
  // 2026-12-27 is the last Sunday of 2026-Q4.
  const reminder = onDay(plan({ now: at("2026-12-24", 9) }), "2026-12-27");

  assert.deepEqual(reminder, {
    id: REVIEW_REMINDER_IDS[3],
    at: isoAt("2026-12-27", NINE_PM),
    title: "Close the quarter",
    body: `${closingQuestion("quarter")} Then: Weekly retro · Close the day.`,
    review: "quarter",
    period: "2026-Q4",
  });
});

test("December 31 asks for Close the year first", () => {
  const reminder = onDay(plan({ now: at("2026-12-30", 9) }), "2026-12-31");

  assert.ok(reminder);
  assert.equal(reminder.title, "Close the year");
  assert.equal(reminder.body, `${closingQuestion("year")} Then: Close the day.`);
  assert.equal(reminder.review, "year");
  assert.equal(reminder.period, "2026");
});

test("a Day's review periods are its year, quarter, week and the Day", () => {
  assert.deepEqual(reviewPeriodsOf(THURSDAY), ["2026", "2026-Q4", "2026-W50", THURSDAY]);
});
