import {
  habitHistory,
  hasHistory,
  historyStrip,
  historyTotalsLabel,
  loggedLabel,
  periodNotes,
  type HabitHistory,
} from "@/core/habit-history";
import type { Habit } from "@/core/habits-view";
import { makeHabit, target } from "./helpers/habit";
import {
  emptyRecords,
  PATTERN_START,
  patternDay,
  patternNoon,
  recordsFromPattern,
} from "./helpers/records";

/** One 40-minute Duration entry. */
const entry = (id: number) => ({ id, startTime: "22:00", minutes: 40 });

const daily = makeHabit({ startDate: PATTERN_START });

/** The History on the pattern's last day, as today. */
const historyOf = (pattern: string, habit: Habit = daily) =>
  habitHistory(
    habit,
    recordsFromPattern(pattern),
    patternNoon(pattern.replaceAll(" ", "").length - 1),
  );

/** Each period's mark or logged count, oldest first, so a test reads like its pattern. */
const marks = (history: HabitHistory) =>
  history.kind === "good"
    ? history.periods.map(({ mark }) => mark).toReversed()
    : history.periods.map(({ logged }) => logged).toReversed();

describe("who has a History", () => {
  test.each([
    ["a daily good Habit", makeHabit(), true],
    [
      "a fixed-weekday Habit",
      makeHabit({ target: { type: "days", count: 2, days: [1, 3] } }),
      true,
    ],
    ["an N-a-week Habit", makeHabit({ target: target.weekly(3) }), true],
    ["an N-a-month Habit", makeHabit({ target: target.monthly(2) }), true],
    ["an Every N days Habit", makeHabit({ target: target.interval(3) }), true],
    ["a bad Habit", makeHabit({ kind: "bad" }), true],
    ["a One-off", makeHabit({ target: target.once() }), false],
    ["a Reference Habit", makeHabit({ target: { type: "none", count: 0, days: [] } }), false],
  ])("%s: %s", (_, habit, expected) => {
    expect(hasHistory(habit)).toBe(expected);
  });
});

describe("a Habit with no recurring target", () => {
  test("counts by the day, like a daily Habit", () => {
    const reference = makeHabit({
      startDate: PATTERN_START,
      target: { type: "none", count: 0, days: [] },
    });

    expect(historyOf("D", reference).unit).toBe("day");
  });
});

describe("a Habit with no start date", () => {
  test.each([
    ["a daily Habit", makeHabit({ startDate: "" })],
    ["an N-a-week Habit", makeHabit({ startDate: "", target: target.weekly(3) })],
    ["an N-a-month Habit", makeHabit({ startDate: "", target: target.monthly(2) })],
    ["a bad Habit", makeHabit({ startDate: "", kind: "bad" })],
  ])("%s has no periods yet", (_, habit) => {
    expect(historyOf("DD", habit).periods).toEqual([]);
  });
});

describe("a daily Habit", () => {
  test("counts each day from the start date as hit or missed, newest first", () => {
    const history = historyOf("DxD.D");

    expect(marks(history)).toEqual(["hit", "missed", "hit", "missed", "hit"]);
    expect(history).toMatchObject({ kind: "good", unit: "day", hits: 3, misses: 2 });
    expect(history.periods[0]).toEqual({ label: "Fri 9 Oct", start: patternDay(4), mark: "hit" });
  });

  test("leaves out the days before the start date", () => {
    const history = historyOf("DDDD", makeHabit({ startDate: patternDay(2) }));

    expect(marks(history)).toEqual(["hit", "hit"]);
  });

  test("has no periods before a start date in the future", () => {
    const later = makeHabit({ startDate: patternDay(5) });

    expect(historyOf("..", later).periods).toEqual([]);
  });

  test("counts neither a Skip of either cause, a Rest day nor today while it is open", () => {
    expect(marks(historyOf("oaR."))).toEqual(["skipped", "skipped", "rest", "open"]);
    expect(historyOf("oaR.")).toMatchObject({ hits: 0, misses: 0 });
  });

  test("counts a Rest day that was done anyway as a hit", () => {
    const habit = makeHabit({ startDate: PATTERN_START });

    const history = habitHistory(
      habit,
      emptyRecords({
        counts: { [patternDay(0)]: { up: 1 } },
        restPeriods: [{ start: patternDay(0), end: patternDay(0) }],
      }),
      patternNoon(1),
    );

    expect(marks(history)).toEqual(["hit", "open"]);
  });

  test("counts no day outside a Season", () => {
    const seasonal = makeHabit({
      startDate: PATTERN_START,
      seasons: [{ start: patternDay(2), end: null }],
    });

    expect(marks(historyOf("..D.", seasonal))).toEqual(["off-season", "off-season", "hit", "open"]);
  });
});

describe("a fixed-weekday Habit", () => {
  const monWedFri = makeHabit({
    startDate: PATTERN_START,
    target: { type: "days", count: 3, days: [1, 3, 5] },
  });

  test("counts only its weekdays", () => {
    const history = historyOf("D.x.DDD x.", monWedFri);

    expect(history.periods.map(({ start }) => start).toReversed()).toEqual([
      patternDay(0),
      patternDay(2),
      patternDay(4),
      patternDay(7),
    ]);
    expect(marks(history)).toEqual(["hit", "missed", "hit", "missed"]);
  });
});

describe("an N-a-week Habit", () => {
  const threeAWeek = makeHabit({
    startDate: PATTERN_START,
    target: target.weekly(3),
  });

  test("counts weeks: a hit meets N, a miss falls short", () => {
    const history = historyOf("D.D.D.. D...... D", threeAWeek);

    expect(marks(history)).toEqual(["hit", "missed", "open"]);
    expect(history).toMatchObject({ unit: "week", hits: 1, misses: 1 });
    expect(history.periods.at(-1)?.label).toBe("Week of 5 Oct");
  });

  test("adds a counted Habit's count toward N", () => {
    const counted = { ...threeAWeek, record: "count" as const };

    expect(marks(historyOf("3...... .", counted))).toEqual(["hit", "open"]);
  });

  test("counts a week this week's done days meet as a hit before it ends", () => {
    expect(marks(historyOf("DDD", threeAWeek))).toEqual(["hit"]);
  });

  test("counts neither a week its Skips cover nor one its Rest days cover", () => {
    expect(marks(historyOf("DDa.... DDR.... .", threeAWeek))).toEqual(["skipped", "rest", "open"]);
  });

  test("counts no week outside a Season", () => {
    const seasonal = { ...threeAWeek, seasons: [{ start: patternDay(7), end: null }] };

    expect(marks(historyOf("....... D", seasonal))).toEqual(["off-season", "open"]);
  });

  test("covers the days of the first week before the start date", () => {
    const lateStart = { ...threeAWeek, startDate: patternDay(4) };

    expect(marks(historyOf("....DD. .", lateStart))).toEqual(["skipped", "open"]);
  });
});

describe("an N-a-month Habit", () => {
  // PATTERN_START is 5 Oct, so offset 27 is 1 Nov.
  const twoAMonth = makeHabit({
    startDate: PATTERN_START,
    target: target.monthly(2),
  });

  test("counts calendar months from the start date's month, labelled by month", () => {
    const history = historyOf(`D.D${".".repeat(24)}D`, twoAMonth);

    expect(marks(history)).toEqual(["hit", "open"]);
    expect(history).toMatchObject({ unit: "month", hits: 1, misses: 0 });
    expect(history.periods.map(({ label, start }) => [label, start])).toEqual([
      ["November 2026", "2026-11-01"],
      ["October 2026", "2026-10-01"],
    ]);
  });

  test("a month short of N is missed once it ends", () => {
    const pattern = `DD${".".repeat(25)} D${".".repeat(29)} .`;

    expect(marks(historyOf(pattern, twoAMonth))).toEqual(["hit", "missed", "open"]);
  });

  test("a bad Habit sums its month", () => {
    const weed = { ...twoAMonth, kind: "bad" as const, record: "count" as const };

    const pattern = `3.D${".".repeat(24)}D`;

    expect(marks(historyOf(pattern, weed))).toEqual([4, 1]);
  });
});

describe("an Every N days Habit", () => {
  test("counts only its due days, every N days from the start date", () => {
    const everyThree = makeHabit({
      startDate: PATTERN_START,
      target: target.interval(3),
    });

    const history = historyOf("D..x..D", everyThree);

    expect(history.periods.map(({ start }) => start).toReversed()).toEqual([
      patternDay(0),
      patternDay(3),
      patternDay(6),
    ]);
    expect(marks(history)).toEqual(["hit", "missed", "hit"]);
    expect(history.unit).toBe("day");
  });
});

describe("a bad Habit", () => {
  test("shows the logged count per day, never hit or missed", () => {
    const weed = makeHabit({ startDate: PATTERN_START, kind: "bad", record: "count" });
    const history = historyOf("3.D.", weed);

    expect(history).toMatchObject({ kind: "bad", unit: "day", logged: 4 });
    expect(marks(history)).toEqual([3, 0, 1, 0]);
  });

  test("counts a timed Habit's entries and sums a week", () => {
    const weed = makeHabit({
      startDate: PATTERN_START,
      kind: "bad",
      record: "duration",
      targetMinutes: 30,
      target: target.weekly(2),
    });

    const history = habitHistory(
      weed,
      emptyRecords({
        durations: {
          [patternDay(1)]: { up: [entry(1), entry(2)] },
          [patternDay(8)]: { up: [entry(3)] },
        },
      }),
      patternNoon(8),
    );

    expect(marks(history)).toEqual([2, 1]);
  });
});

describe("periodNotes", () => {
  // PATTERN_START is Mon 5 Oct; patternDay(8) is Tue 13 Oct.
  const notes = {
    [patternDay(0)]: { walk: ["Lakeshore", "High Park"], run: ["Track"] },
    [patternDay(8)]: { walk: ["Ravine"] },
  };

  test("a Day lists its own notes, as written", () => {
    expect(periodNotes(notes, "walk", "day", patternDay(0))).toEqual(["Lakeshore", "High Park"]);
    expect(periodNotes(notes, "walk", "day", patternDay(1))).toEqual([]);
  });

  test("a week or a month names each note's Day", () => {
    expect(periodNotes(notes, "walk", "week", patternDay(7))).toEqual(["Tue 13 Oct: Ravine"]);
    expect(periodNotes(notes, "walk", "month", "2026-10-01")).toEqual([
      "Mon 5 Oct: Lakeshore",
      "Mon 5 Oct: High Park",
      "Tue 13 Oct: Ravine",
    ]);
  });
});

describe("labels", () => {
  test("totals read hits, misses and the hit rate", () => {
    expect(historyTotalsLabel(historyOf("DDDx."))).toBe("3 hit · 1 missed · 75%");
  });

  test("totals leave out the rate before anything counts", () => {
    expect(historyTotalsLabel(historyOf("."))).toBe("0 hit · 0 missed");
  });

  test("a bad Habit's totals read neutrally", () => {
    const weed = makeHabit({ startDate: PATTERN_START, kind: "bad" });

    expect(historyTotalsLabel(historyOf("D", weed))).toBe("Logged once in 1 day");
    expect(historyTotalsLabel(historyOf("D.", weed))).toBe("Logged once in 2 days");
    expect(historyTotalsLabel(historyOf("DD.", { ...weed, record: "count" }))).toBe(
      "Logged 2 times in 3 days",
    );
  });

  test.each([
    [0, "not logged"],
    [1, "logged once"],
    [3, "logged 3 times"],
  ])("%i logs read %s", (logged, label) => {
    expect(loggedLabel(logged)).toBe(label);
  });
});

test("the strip shows the last 7 periods, oldest first", () => {
  expect(historyStrip([9, 8, 7, 6, 5, 4, 3, 2, 1])).toEqual([3, 4, 5, 6, 7, 8, 9]);
});
