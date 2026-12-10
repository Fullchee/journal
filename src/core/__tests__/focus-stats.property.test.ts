import assert from "node:assert/strict";
import fc from "fast-check";
import { focusMinutesByDay, type FocusSection } from "@/core/focus-stats";

const MINUTE_MS = 60_000;
const FROM = Date.parse("2026-11-09T05:00:00Z");

// Whole-minute instants within two weeks, so rounding never blurs a merge.
const anySection = fc
  .record({ start: fc.integer({ min: 0, max: 20_160 }), length: fc.integer({ min: 0, max: 180 }) })
  .map(({ start, length }): FocusSection => ({
    label: "Write the rules table",
    plannedMinutes: 25,
    startedAt: new Date(FROM + start * MINUTE_MS).toISOString(),
    endedAt: new Date(FROM + (start + length) * MINUTE_MS).toISOString(),
    outcome: "done",
  }));

const totalMinutes = (sections: FocusSection[]) =>
  focusMinutesByDay(sections).reduce((total, { minutes }) => total + minutes, 0);

const runMinutes = ({ startedAt, endedAt }: FocusSection) =>
  (Date.parse(endedAt) - Date.parse(startedAt)) / MINUTE_MS;

test("merged focus minutes never exceed the Sections' summed run time", () => {
  fc.assert(
    fc.property(fc.array(anySection, { maxLength: 12 }), (sections) => {
      assert.ok(totalMinutes(sections) <= sections.reduce((total, s) => total + runMinutes(s), 0));
    }),
  );
});

test("Sections that never touch keep each Section's run time", () => {
  // Each Section runs inside its own two-hour slot, ending before the next slot starts.
  const apart = fc.uniqueArray(fc.integer({ min: 0, max: 167 }), { maxLength: 12 }).chain((slots) =>
    fc.tuple(
      ...slots.map((slot) =>
        fc.integer({ min: 0, max: 119 }).map((length): FocusSection => ({
          label: "Write the rules table",
          plannedMinutes: 25,
          startedAt: new Date(FROM + slot * 120 * MINUTE_MS).toISOString(),
          endedAt: new Date(FROM + (slot * 120 + length) * MINUTE_MS).toISOString(),
          outcome: "missed",
        })),
      ),
    ),
  );

  fc.assert(
    fc.property(apart, (sections) => {
      assert.equal(
        totalMinutes(sections),
        sections.reduce((total, s) => total + runMinutes(s), 0),
      );
    }),
  );
});
