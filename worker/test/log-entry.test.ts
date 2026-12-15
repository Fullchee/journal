import assert from "node:assert/strict";
import { readEntry, readTime } from "@worker/lib/log-entry";
import type { LogContext } from "@worker/lib/log-plan";

const ctx: LogContext = { habits: [], today: "2026-11-06", time: "10:00" };

const problemOf = (verdict: ReturnType<typeof readEntry>["date"]) => {
  assert.ok(verdict !== undefined && "problem" in verdict);

  return verdict.problem("YouTube");
};

test("readTime pads a one-digit hour and refuses anything else", () => {
  assert.equal(readTime("8:05"), "08:05");
  assert.equal(readTime("23:59"), "23:59");

  for (const time of ["24:00", "8am", "08:60", ""]) assert.equal(readTime(time), null);
});

test("a fully valid entry reads every field as its value", () => {
  assert.deepEqual(
    readEntry(
      { date: "2026-11-05", start_time: "21:00", minutes: 30, count: 3, note: " a\n b " },
      ctx,
    ),
    {
      date: { value: "2026-11-05" },
      start_time: { value: "21:00" },
      minutes: { value: 30 },
      count: 3,
      note: "a b",
    },
  );
});

test("a field the model left out has no verdict, except minutes, which are always needed", () => {
  const reading = readEntry({}, ctx);

  assert.deepEqual(Object.keys(reading), ["minutes", "note"]);
  assert.ok("problem" in reading.minutes);
  assert.equal(reading.note, "");
});

for (const date of ["2026-11-07", "yesterday", "2026-02-30"])
  test(`the date "${date}" fails with which day`, () => {
    assert.equal(problemOf(readEntry({ date }, ctx).date), "Which day was YouTube?");
  });

for (const start of ["25:00", "8am", "08:60"])
  test(`a start time of "${start}" fails with what time`, () => {
    assert.equal(
      problemOf(readEntry({ start_time: start }, ctx).start_time),
      "What time did YouTube start?",
    );
  });

test("a start time later today fails, on a given or a missing date", () => {
  const text = "9:00 PM today hasn't come yet. What time did YouTube start?";

  assert.equal(problemOf(readEntry({ start_time: "21:00" }, ctx).start_time), text);
  assert.equal(
    problemOf(readEntry({ date: "2026-11-06", start_time: "21:00" }, ctx).start_time),
    text,
  );
});

for (const minutes of [undefined, 0, 1441, 2.5])
  test(`${minutes} minutes fails with how many`, () => {
    const verdict = readEntry({ minutes }, ctx).minutes;

    assert.ok("problem" in verdict);
    assert.equal(verdict.problem("YouTube"), "How many minutes of YouTube?");
  });

for (const count of [0, -2, 1.5])
  test(`a count of ${count} is left out`, () => {
    assert.equal(readEntry({ count }, ctx).count, undefined);
  });

test("a long note is cut to fit", () => {
  assert.equal(readEntry({ note: "x".repeat(250) }, ctx).note, "x".repeat(200));
});

test("a start time later today fails when the date fails too, since the form shows today", () => {
  assert.ok(
    "problem" in (readEntry({ date: "yesterday", start_time: "21:00" }, ctx).start_time ?? {}),
  );
});
