import { habitStrength, strengthLabel } from "@/core/habit-strength";
import type { Durations, Habit } from "@/core/habits-view";
import type { RestPeriod, HabitRecords } from "@/core";
import { makeHabit, target } from "./helpers/habit";
import {
  emptyRecords,
  PATTERN_START,
  patternDay,
  patternNoon,
  recordsFromPattern,
} from "./helpers/records";

const lastDay = (pattern: string) => pattern.replaceAll(" ", "").length - 1;

/** The Strength at noon on the pattern's last day. */
function strengthOf(pattern: string, habit: Habit, extra: Partial<HabitRecords> = {}) {
  return habitStrength(
    habit,
    { ...recordsFromPattern(pattern), ...extra },
    patternNoon(lastDay(pattern)),
  );
}

const daily = makeHabit({ startDate: PATTERN_START });

const entry = (id: number, minutes: number) => ({ id, startTime: "22:00", minutes });

// Loop's daily multiplier for a daily Habit.
const DAILY = 0.5 ** (1 / 13);

describe("habitStrength", () => {
  test("is null before any period counts", () => {
    expect(strengthOf(".", daily)).toBeNull();
    expect(
      habitStrength(makeHabit({ startDate: "2099-01-01" }), emptyRecords(), new Date()),
    ).toBeNull();
  });

  test("each hit moves it toward 1 by Loop's daily multiplier", () => {
    expect(strengthOf("DD", daily)).toBeCloseTo(1 - DAILY ** 2);
  });

  test("one miss is a dip, not a reset", () => {
    const before = strengthOf("DDDDDDDDDD.", daily);
    const after = strengthOf("DDDDDDDDDDx.", daily);

    expect(after).toBeCloseTo((before ?? 0) * DAILY);
  });

  test("a Skip, a Rest day and today while open leave it as it was", () => {
    const base = strengthOf("DDD", daily);

    expect(strengthOf("DDDo", daily)).toBeCloseTo(base ?? 0);
    expect(strengthOf("DDDR", daily)).toBeCloseTo(base ?? 0);
    expect(strengthOf("DDD.", daily)).toBeCloseTo(base ?? 0);
  });

  test("days outside a Season leave it as it was", () => {
    const seasonal = makeHabit({
      startDate: PATTERN_START,
      seasons: [{ start: patternDay(0), end: patternDay(1) }],
    });

    expect(strengthOf("DD..", seasonal)).toBeCloseTo(strengthOf("DD", daily) ?? 0);
  });

  test("a weekday Habit counts only its due days, each worth 7 ÷ its weekdays", () => {
    const monWed = makeHabit({
      startDate: PATTERN_START,
      target: { type: "days", count: 2, days: [1, 3] },
    });

    const multiplier = 0.5 ** ((Math.sqrt(2 / 7) * 3.5) / 13);

    expect(strengthOf("D.D....", monWed)).toBeCloseTo(1 - multiplier ** 2);
  });

  test("an N-a-week Habit moves once a week", () => {
    const twice = makeHabit({
      startDate: PATTERN_START,
      target: target.weekly(2),
    });

    const multiplier = 0.5 ** ((Math.sqrt(2 / 7) * 7) / 13);

    expect(strengthOf("D.D.... ....... .", twice)).toBeCloseTo((1 - multiplier) * multiplier);
  });

  test("an N-a-month Habit moves once a month", () => {
    const monthly = makeHabit({
      startDate: PATTERN_START,
      target: target.monthly(2),
    });

    const perDay = 2 / (365.25 / 12);
    const month = 0.5 ** ((Math.sqrt(perDay) * (365.25 / 12)) / 13);

    // October 5 to November 1: October holds 2, and November is still open.
    expect(strengthOf(`D.D${".".repeat(25)}`, monthly)).toBeCloseTo(1 - month);
  });

  test("an Every N days Habit counts only its due days, each worth N days", () => {
    const everyThird = makeHabit({
      startDate: PATTERN_START,
      target: target.interval(3),
    });

    const multiplier = 0.5 ** ((Math.sqrt(1 / 3) * 3) / 13);

    expect(strengthOf("D..D", everyThird)).toBeCloseTo(1 - multiplier ** 2);
  });
});

describe("a tree's Strength", () => {
  const tree = makeHabit({
    startDate: PATTERN_START,
    trees: [{ start: patternDay(3), end: null }],
  });

  test("a day with nothing logged leaves it as it was", () => {
    expect(strengthOf("DDD.", tree)).toBeCloseTo(strengthOf("DDD", daily) ?? 0);
    expect(strengthOf("DDD..", tree)).toBeCloseTo(strengthOf("DDD", daily) ?? 0);
  });

  test("a logged day is a hit, and a Not done is a miss", () => {
    expect(strengthOf("DDDD.", tree)).toBeCloseTo(strengthOf("DDDD", daily) ?? 0);
    expect(strengthOf("DDDx.", tree)).toBeCloseTo(strengthOf("DDDx.", daily) ?? 0);
  });

  test("an unlogged day before the yes or after Slipped is still a miss", () => {
    const slipped = makeHabit({ ...tree, trees: [{ start: patternDay(3), end: patternDay(4) }] });

    expect(strengthOf("DD.D..", slipped)).toBeCloseTo(strengthOf("DD.D..", daily) ?? 0);
    expect(strengthOf("DDD...", slipped)).toBeCloseTo(strengthOf("DDDx.", daily) ?? 0);
  });

  test("a week with nothing logged leaves it as it was, but a logged Duration counts", () => {
    const twice = makeHabit({
      startDate: PATTERN_START,
      target: target.weekly(2),
      trees: [{ start: patternDay(7), end: null }],
    });

    const durations: Durations = { [patternDay(8)]: { up: [entry(1, 10)] } };

    expect(strengthOf("DD..... ....... .", twice)).toBeCloseTo(strengthOf("DD..... .", twice) ?? 0);
    expect(strengthOf("DD..... ....... .", twice, { durations })).toBeLessThan(
      strengthOf("DD..... .", twice) ?? 0,
    );
  });
});

describe("a bad Habit's Strength", () => {
  const weed = makeHabit({ startDate: PATTERN_START, kind: "bad", record: "count" });

  test("a day under the limit is a hit and a day over it a miss", () => {
    expect(strengthOf("..", weed)).toBeCloseTo(1 - DAILY);
    expect(strengthOf("3.", weed)).toBe(0);
  });

  test("today counts only once it is over the limit", () => {
    expect(strengthOf(".", weed)).toBeNull();
    expect(strengthOf("3", weed)).toBe(0);
  });

  test("a week stays under while it holds at most N", () => {
    const weekly = makeHabit({ ...weed, target: target.weekly(3) });
    const multiplier = 0.5 ** ((Math.sqrt(3 / 7) * 7) / 13);

    expect(strengthOf("3...... .", weekly)).toBeCloseTo(1 - multiplier);
    expect(strengthOf("3D..... .", weekly)).toBe(0);
  });

  test("a month stays under while it holds at most N", () => {
    const monthly = makeHabit({ ...weed, target: target.monthly(3) });

    expect(strengthOf(`33${".".repeat(26)}`, monthly)).toBe(0);
  });

  test("a Skip, a Rest day and a day outside a Season leave it as it was", () => {
    const base = strengthOf("...", weed);

    expect(strengthOf("..o.", weed)).toBeCloseTo(base ?? 0);
    expect(strengthOf("..R.", weed)).toBeCloseTo(base ?? 0);

    const seasonal = makeHabit({
      ...weed,
      seasons: [{ start: patternDay(0), end: patternDay(1) }],
    });

    expect(strengthOf("....", seasonal)).toBeCloseTo(base ?? 0);
  });

  test("going over the limit on a paused day still counts", () => {
    const rest: RestPeriod[] = [{ start: patternDay(0), end: patternDay(0) }];

    expect(strengthOf("3.", weed, { restPeriods: rest })).toBe(0);
  });

  test("a week freezes only when every day of it was paused", () => {
    const weekly = makeHabit({ ...weed, target: target.weekly(3) });
    const multiplier = 0.5 ** ((Math.sqrt(3 / 7) * 7) / 13);

    expect(strengthOf("RRRRRRR .", weekly)).toBeNull();
    expect(strengthOf("RRRRRR. .", weekly)).toBeCloseTo(1 - multiplier);
  });

  describe("a timed one", () => {
    const timed = makeHabit({ ...weed, record: "duration", targetMinutes: 30 });

    test("stays under while each day's minutes fit, whatever the entries", () => {
      const durations: Durations = { [PATTERN_START]: { up: [entry(1, 10), entry(2, 15)] } };

      expect(strengthOf("..", timed, { durations })).toBeCloseTo(1 - DAILY);
    });

    test("goes over when a day passes its minutes", () => {
      const durations: Durations = { [PATTERN_START]: { up: [entry(1, 40)] } };

      expect(strengthOf("..", timed, { durations })).toBe(0);
    });

    test("goes over when more days have entries than the week allows", () => {
      const weekly = makeHabit({ ...timed, target: target.weekly(1) });

      const durations: Durations = {
        [patternDay(0)]: { up: [entry(1, 10)] },
        [patternDay(1)]: { up: [entry(2, 10)] },
      };

      expect(strengthOf("....... .", weekly, { durations })).toBe(0);
    });
  });
});

test("strengthLabel rounds to a whole percent", () => {
  expect(strengthLabel(0.644)).toBe("Strength 64%");
});
