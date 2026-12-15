import assert from "node:assert/strict";
import { habitsOnPhone, phoneSettingsFor, type PhoneSetting } from "@/core/phones";
import { makeHabit } from "./helpers/habit";

const run = makeHabit({ id: "run", alarm: { time: "07:00", kind: "alarm", sound: "default" } });

const read = makeHabit({
  id: "read",
  alarm: { time: "21:00", kind: "persistent", sound: "default" },
});

const stretch = makeHabit({ id: "stretch", alarm: null });

const settings: PhoneSetting[] = [
  { habitId: "run", device: "work-phone", time: null },
  { habitId: "read", device: "work-phone", time: "20:30" },
  { habitId: "run", device: "pixel-8", time: "06:45" },
  { habitId: "stretch", device: "work-phone", time: "09:00" },
];

test("a Phone setting turns an Alarm off or moves its time on that Phone only, keeping its kind", () => {
  const [onRun, onRead, onStretch] = habitsOnPhone([run, read, stretch], settings, "work-phone");

  assert.equal(onRun?.alarm, null);
  assert.deepEqual(onRead?.alarm, { time: "20:30", kind: "persistent", sound: "default" });
  assert.equal(onStretch?.alarm, null, "a Habit with no Alarm gets none from a Phone setting");
});

test("a Phone with no settings rings every Alarm at the Habit's time", () => {
  assert.deepEqual(habitsOnPhone([run, read], settings, "new-phone"), [run, read]);
});

test("a Phone's settings are only its own, keyed by Habit", () => {
  assert.deepEqual(
    phoneSettingsFor(settings, "pixel-8"),
    new Map([["run", { habitId: "run", device: "pixel-8", time: "06:45" }]]),
  );
});
