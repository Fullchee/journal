import assert from "node:assert/strict";
import fc from "fast-check";
import {
  clockLabel,
  dayOfWeek,
  daysBetween,
  formatMinutes,
  isoAt,
  minutesOf,
  mondayOf,
  monthDaysOf,
  shiftDay,
  torontoDay,
  torontoTime,
  weekOf,
} from "@/core/calendar";

// Random Days almost never land on a DST change, so draw those often.
const springForward = ["2025-03-09", "2026-03-08"];
const dstDay = fc.constantFrom(...springForward, "2025-11-02", "2026-11-01");

const anyDay = fc.oneof(
  fc
    .date({ min: new Date("1970-01-01"), max: new Date("2100-12-31"), noInvalidDate: true })
    .map((date) => date.toISOString().slice(0, 10)),
  dstDay,
);

const anyMinute = fc.integer({ min: 0, max: 1439 });

test("shiftDay moves forward and back by the same Days", () => {
  fc.assert(
    fc.property(anyDay, fc.integer({ min: -4000, max: 4000 }), (day, days) => {
      assert.equal(shiftDay(shiftDay(day, days), -days), day);
      assert.equal(daysBetween(day, shiftDay(day, days)), days);
    }),
  );
});

test("weekOf runs Monday to Sunday and holds its Day", () => {
  fc.assert(
    fc.property(anyDay, (day) => {
      const week = weekOf(day);

      assert.equal(week.length, 7);
      assert.equal(dayOfWeek(mondayOf(day)), 1);
      assert.ok(week.includes(day));
    }),
  );
});

test("monthDaysOf lists one whole month that holds its Day", () => {
  fc.assert(
    fc.property(anyDay, (day) => {
      const month = monthDaysOf(day);

      assert.ok(month.length >= 28 && month.length <= 31);
      assert.ok(month.every((d) => d.slice(0, 7) === day.slice(0, 7)));
      assert.equal(shiftDay(month.at(-1) ?? day, 1).slice(8), "01");
      assert.ok(month.includes(day));
    }),
  );
});

test("minutesOf reads back what formatMinutes writes", () => {
  fc.assert(
    fc.property(anyMinute, (minutes) => {
      assert.equal(minutesOf(formatMinutes(minutes)), minutes);
    }),
  );
});

test("clockLabel keeps the minutes and marks noon onward as PM", () => {
  fc.assert(
    fc.property(anyMinute, (minutes) => {
      const label = clockLabel(formatMinutes(minutes));

      assert.match(label, /^(1[0-2]|[1-9]):[0-5]\d (AM|PM)$/);
      assert.equal(label.endsWith("PM"), minutes >= 720);
      assert.equal(label.slice(-5, -3), formatMinutes(minutes).slice(3));
    }),
  );
});

// 02:00 to 02:59 never happens on a spring-forward Day.
const skipped = (day: string, minutes: number) =>
  springForward.includes(day) && minutes >= 120 && minutes < 180;

test("isoAt lands on its Day at its Toronto time", () => {
  fc.assert(
    fc.property(anyDay, anyMinute, (day, minutes) => {
      fc.pre(!skipped(day, minutes));
      const at = isoAt(day, minutes);

      assert.equal(torontoDay(at), day);
      assert.equal(torontoTime(at), formatMinutes(minutes));
    }),
  );
});

// Toronto's clocks change at 02:00.
const nearChange = fc.integer({ min: 60, max: 200 });

// Bug: isoAt("2026-03-08", 150) gives 01:30, an hour before 01:59. Drop `.failing` once isoAt moves skipped times forward.
test.failing("isoAt never goes back in time as the minutes grow", () => {
  fc.assert(
    fc.property(dstDay, nearChange, nearChange, (day, a, b) => {
      const [early, late] = a < b ? [a, b] : [b, a];

      assert.ok(isoAt(day, early) <= isoAt(day, late));
    }),
  );
});
