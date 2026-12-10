import assert from "node:assert/strict";
import { isoAt } from "@/core/calendar";
import {
  dayTimeline,
  eventName,
  hourLabel,
  type PomodoroDayBody,
  type PomodoroNow,
} from "@/core/pomodoro-day";

const DAY = "2026-12-10";

// Minutes after midnight on DAY, as a UTC instant.
const at = (minutes: number) => isoAt(DAY, minutes);

const section = (start: number, minutes: number, outcome: "done" | "missed" = "done") => ({
  clientId: `s${start}`,
  device: "mac",
  task: "Ship the Day timeline",
  label: "Write the tests",
  plannedMinutes: 25,
  startedAt: at(start),
  endedAt: at(start + minutes),
  outcome,
});

const event = (minute: number, type: string, detail = "") => ({
  clientId: `e${minute}`,
  device: "mac",
  at: at(minute),
  type,
  detail,
});

const day = (over: Partial<PomodoroDayBody> = {}): PomodoroDayBody => ({
  day: DAY,
  sections: [],
  events: [],
  ...over,
});

const IDLE: PomodoroNow = { state: "idle" };

// 14:43 on DAY.
const NOW = new Date(at(883));

const timeline = (body: PomodoroDayBody, running: PomodoroNow | undefined = IDLE, now = NOW) =>
  dayTimeline(body, { running, now });

test("an empty Day spans 7 AM to 10 PM with the now line", () => {
  const empty = timeline(day());

  assert.equal(empty.first, 420);
  assert.equal(empty.last, 1320);
  assert.equal(empty.hours.length, 15);
  assert.deepEqual(empty.now, { minute: 883, label: "2:43 PM" });
  assert.equal(empty.standupNote, null);
  assert.equal(empty.running, null);
});

test("another Day has no now line", () => {
  const tomorrow = new Date(isoAt("2026-12-11", 600));

  assert.equal(timeline(day(), IDLE, tomorrow).now, null);
});

test("Sections become blocks with their start, length and outcome", () => {
  const { sections } = timeline(day({ sections: [section(794, 40, "missed")] }));

  assert.deepEqual(sections, [
    {
      key: "s794",
      start: 794,
      end: 834,
      label: "Write the tests",
      task: "Ship the Day timeline",
      outcome: "missed",
      startLabel: "1:14 PM",
      minutes: 40,
    },
  ]);
});

test("the grid grows to hold an early start and a late end, and stops at midnight", () => {
  const grid = timeline(day({ sections: [section(330, 25), section(1420, 45)] }));

  assert.equal(grid.first, 300);
  assert.equal(grid.last, 1440);
  assert.equal(grid.sections[1]?.end, 1440);
  assert.equal(grid.hours.at(-1), 1380);
});

test("a Break runs its length plus its extensions, until the next Section starts", () => {
  const { breaks } = timeline(
    day({
      sections: [section(600, 25), section(640, 25)],
      events: [
        event(625, "break", "5 min"),
        event(628, "break-extended", "+10 min"),
        event(665, "break", "10 min"),
        event(670, "break-extended", "+3 min"),
        event(671, "break-extended", "longer"),
      ],
    }),
  );

  assert.deepEqual(
    breaks.map(({ start, end, minutes }) => ({ start, end, minutes })),
    [
      { start: 625, end: 640, minutes: 15 },
      { start: 665, end: 678, minutes: 13 },
    ],
  );
});

test("a Break whose length can't be read lasts 5 minutes", () => {
  const { breaks } = timeline(day({ events: [event(700, "break", "a while")] }));

  assert.equal(breaks[0]?.end, 705);
});

test("point events become markers; tamper ones are flagged", () => {
  const { markers } = timeline(
    day({
      events: [
        event(600, "intention", "Write the tests"),
        event(610, "tamper-app-killed", "during a Break"),
      ],
    }),
  );

  assert.deepEqual(
    markers.map(({ minute, name, detail, timeLabel, tamper }) => ({
      minute,
      name,
      detail,
      timeLabel,
      tamper,
    })),
    [
      {
        minute: 600,
        name: "Intention",
        detail: "Write the tests",
        timeLabel: "10:00 AM",
        tamper: false,
      },
      {
        minute: 610,
        name: "Tamper app killed",
        detail: "during a Break",
        timeLabel: "10:10 AM",
        tamper: true,
      },
    ],
  );
});

test("the newest Stand-up note wins and draws no marker", () => {
  const { standupNote, markers } = timeline(
    day({ events: [event(600, "standup-note", "First"), event(900, "standup-note", "Second")] }),
  );

  assert.equal(standupNote, "Second");
  assert.deepEqual(markers, []);
});

test("the running Section draws from its start to its end, only on its own Day", () => {
  const running: PomodoroNow = {
    state: "section",
    label: "Write the tests",
    startedAt: at(870),
    endsAt: at(910),
  };

  assert.deepEqual(timeline(day(), running).running, {
    start: 870,
    end: 910,
    label: "Write the tests",
    startLabel: "2:30 PM",
    minutes: 40,
  });
  assert.equal(timeline(day({ day: "2026-12-09" }), running).running, null);
  assert.equal(timeline(day(), { ...running, state: "break" }).running, null);
  assert.equal(timeline(day(), undefined).running, null);
});

test("eventName and hourLabel", () => {
  assert.equal(eventName("call-hold-ended"), "Call hold ended");
  assert.equal(hourLabel(780), "01:00 PM");
  assert.equal(hourLabel(660), "11:00 AM");
});
