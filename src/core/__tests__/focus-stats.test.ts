import assert from "node:assert/strict";
import { isoAt } from "@/core/calendar";
import {
  breaksLabel,
  focusMinutesByDay,
  focusReadFrom,
  focusStats,
  onTimeLabel,
  plannedLabel,
  tamperLabel,
  tamperName,
  type FocusTally,
} from "@/core/focus-stats";
import type { PomodoroEvent, PomodoroSection } from "@/core/pomodoro";

// Thursday 12 Nov 2026; its week runs Monday 9 to Sunday 15 Nov.
const TODAY = "2026-11-12";

const section = (
  startedAt: string,
  minutes: number,
  over: Partial<PomodoroSection> = {},
): PomodoroSection => ({
  clientId: startedAt,
  device: "mac",
  task: "Ship the Focus page",
  label: "Write the rules table",
  plannedMinutes: 25,
  startedAt: new Date(startedAt).toISOString(),
  endedAt: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
  outcome: "done" as const,
  ...over,
});

const event = (at: string, type: string, detail = ""): PomodoroEvent => ({
  clientId: at,
  device: "mac",
  at: new Date(at).toISOString(),
  type,
  detail,
});

const SECTIONS: PomodoroSection[] = [
  section("2026-11-12T09:00:00-05:00", 20),
  section("2026-11-12T10:00:00-05:00", 25, { outcome: "missed", label: "Ship the spec" }),
  // 23:30 Toronto on the 11th is the 12th in UTC; it counts on the Day it started.
  section("2026-11-11T23:30:00-05:00", 40, { plannedMinutes: 40 }),
  section("2026-11-03T09:00:00-05:00", 30, { plannedMinutes: 30 }),
  // After the Day asked about, so left out.
  section("2026-11-13T09:00:00-05:00", 25),
];

const EVENTS: PomodoroEvent[] = [
  event("2026-11-12T09:20:00-05:00", "break"),
  event("2026-11-12T10:25:00-05:00", "call-hold", "Zoom"),
  event("2026-11-12T11:00:00-05:00", "rested", "Ship the spec"),
  event("2026-11-12T12:00:00-05:00", "tamper-app-killed", "during a Break"),
  event("2026-11-04T12:00:00-05:00", "tamper-clock-changed"),
  event("2026-11-12T13:00:00-05:00", "self-test"),
  event("2026-11-14T12:00:00-05:00", "tamper-lock-escaped"),
];

const stats = focusStats({ sections: SECTIONS, events: EVENTS }, TODAY);

test("focusMinutesByDay sums each Section's run time on the Toronto Day it started, oldest first", () => {
  assert.deepEqual(focusMinutesByDay(SECTIONS.slice(0, 4)), [
    { day: "2026-11-03", minutes: 30 },
    { day: "2026-11-11", minutes: 40 },
    { day: "2026-11-12", minutes: 45 },
  ]);
});

describe("focusMinutesByDay counts a minute two Sections cover once", () => {
  test.each([
    { id: "overlapping", second: section("2026-11-12T10:30:00-05:00", 60), minutes: 90 },
    { id: "inside", second: section("2026-11-12T10:10:00-05:00", 20), minutes: 60 },
    { id: "touching", second: section("2026-11-12T11:00:00-05:00", 15), minutes: 75 },
  ])("$id", ({ second, minutes }) => {
    const first = section("2026-11-12T10:00:00-05:00", 60);

    assert.deepEqual(focusMinutesByDay([second, first]), [{ day: "2026-11-12", minutes }]);
  });

  test("on the Day the merged span started", () => {
    const late = section("2026-11-11T23:30:00-05:00", 60);
    const after = section("2026-11-12T00:15:00-05:00", 30);

    assert.deepEqual(focusMinutesByDay([after, late]), [{ day: "2026-11-11", minutes: 75 }]);
  });
});

test("focusStats counts overlapping Sections' minutes once on the Day the merged span started", () => {
  const late = section("2026-11-11T23:30:00-05:00", 60);
  const after = section("2026-11-12T00:15:00-05:00", 30);
  const { days, weeks } = focusStats({ sections: [late, after], events: [] }, TODAY);

  assert.deepEqual(
    [days[0]?.focusMinutes, days[0]?.sections, days[1]?.focusMinutes, weeks[0]?.focusMinutes],
    [0, 1, 75, 75],
  );
});

test("focusReadFrom starts at the Monday of the eighth week back", () => {
  assert.equal(focusReadFrom(TODAY), "2026-09-21");
});

describe("focusStats", () => {
  test("tallies each of the last 7 Days, newest first", () => {
    assert.deepEqual(
      stats.days.map(({ day }) => day),
      [
        "2026-11-12",
        "2026-11-11",
        "2026-11-10",
        "2026-11-09",
        "2026-11-08",
        "2026-11-07",
        "2026-11-06",
      ],
    );
    assert.deepEqual(stats.days[0], {
      day: "2026-11-12",
      focusMinutes: 45,
      sections: 2,
      onTime: 1,
      plannedMinutes: 50,
      breaksTaken: 2,
      breaksDelayed: 1,
      tamperEvents: 1,
    });
    assert.equal(stats.days[1]?.focusMinutes, 40);
  });

  test("tallies the last 8 weeks from Monday, newest first, leaving out what came after the Day", () => {
    assert.equal(stats.weeks.length, 8);
    assert.deepEqual(stats.weeks[0], {
      from: "2026-11-09",
      focusMinutes: 85,
      sections: 3,
      onTime: 2,
      plannedMinutes: 90,
      breaksTaken: 2,
      breaksDelayed: 1,
      tamperEvents: 1,
    });
    assert.deepEqual(
      [stats.weeks[1]?.from, stats.weeks[1]?.focusMinutes, stats.weeks[1]?.tamperEvents],
      ["2026-11-02", 30, 1],
    );
    assert.equal(stats.weeks[7]?.from, "2026-09-21");
  });

  test("lists the latest Sections with planned and actual minutes, newest first", () => {
    assert.deepEqual(
      stats.sections.map(({ label, plannedMinutes, actualMinutes, outcome }) => [
        label,
        plannedMinutes,
        actualMinutes,
        outcome,
      ]),
      [
        ["Ship the spec", 25, 25, "missed"],
        ["Write the rules table", 25, 20, "done"],
        ["Write the rules table", 40, 40, "done"],
        ["Write the rules table", 30, 30, "done"],
      ],
    );
  });

  test("keeps at most 10 Sections and 10 tamper events", () => {
    const many = Array.from({ length: 12 }, (_, n) => section(isoAt(TODAY, n * 15), 10));

    const tampers = many.map(({ startedAt }) => event(startedAt, "tamper-app-killed"));
    const capped = focusStats({ sections: many, events: tampers }, TODAY);

    assert.equal(capped.sections.length, 10);
    assert.equal(capped.tamper.length, 10);
  });

  test("lists only tamper events, newest first", () => {
    assert.deepEqual(
      stats.tamper.map(({ type }) => type),
      ["tamper-app-killed", "tamper-clock-changed"],
    );
  });
});

const TALLY: FocusTally = {
  focusMinutes: 230,
  sections: 10,
  onTime: 8,
  plannedMinutes: 250,
  breaksTaken: 9,
  breaksDelayed: 2,
  tamperEvents: 0,
};

test.each([
  { tally: TALLY, expected: "8 of 10 on time (80%)" },
  { tally: { ...TALLY, sections: 0, onTime: 0 }, expected: "No Sections" },
])("onTimeLabel gives the share of Sections done in time: $expected", ({ tally, expected }) => {
  assert.equal(onTimeLabel(tally), expected);
});

test.each([
  { tally: TALLY, expected: "9 Breaks taken, 2 delayed by a call" },
  { tally: { ...TALLY, breaksTaken: 1 }, expected: "1 Break taken, 2 delayed by a call" },
])("breaksLabel counts Breaks taken and delayed: $expected", ({ tally, expected }) => {
  assert.equal(breaksLabel(tally), expected);
});

test("plannedLabel compares planned with actual time", () => {
  assert.equal(plannedLabel(TALLY), "Planned 4 h 10 m, took 3 h 50 m");
});

test.each([
  { tamperEvents: 0, expected: "No tamper events" },
  { tamperEvents: 1, expected: "1 tamper event" },
  { tamperEvents: 3, expected: "3 tamper events" },
])("tamperLabel counts tamper events: $expected", ({ tamperEvents, expected }) => {
  assert.equal(tamperLabel({ ...TALLY, tamperEvents }), expected);
});

test("tamperName reads an event type as words", () => {
  assert.equal(tamperName("tamper-app-killed"), "App killed");
});
