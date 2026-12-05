import assert from "node:assert/strict";
import fc from "fast-check";
import { deviceBusy, type Busy, type DeviceEvent } from "@/core/plan-day";

const instant = fc
  .date({ min: new Date("2026-01-01"), max: new Date("2027-01-01"), noInvalidDate: true })
  .map((d) => d.toISOString());

const interval = fc.record({ start: instant, end: instant });

const busyEvent = ({ start, end }: Busy): DeviceEvent => ({
  startDate: start,
  endDate: end,
  allDay: false,
  status: "confirmed",
  availability: "busy",
});

// Each of these breaks exactly one of the three rules, so none blocks time.
const freeTime = fc.oneof(
  interval.map((i) => ({ ...busyEvent(i), allDay: true })),
  interval.map((i) => ({ ...busyEvent(i), status: "canceled" })),
  interval.map((i) => ({ ...busyEvent(i), availability: "free" })),
);

const slot = fc.tuple(interval, fc.array(freeTime, { maxLength: 3 }));

type Slot = [Busy, DeviceEvent[]];

function keepsBusyIntervals(slots: Slot[]) {
  const events = slots.flatMap(([busy, free]) => [...free, busyEvent(busy)]);

  assert.deepEqual(
    deviceBusy(events),
    slots.map(([{ start, end }]) => ({ start, end })),
  );
}

test("deviceBusy keeps the busy events' intervals in order, whatever free time sits between", () => {
  fc.assert(fc.property(fc.array(slot), keepsBusyIntervals));
});
