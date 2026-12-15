import assert from "node:assert/strict";
import { elapsedMinutes, eventName } from "@/core/pomodoro";

test("eventName reads an event type as words", () => {
  assert.equal(eventName("call-hold-ended"), "Call hold ended");
});

test("elapsedMinutes rounds to the nearest whole minute", () => {
  assert.equal(elapsedMinutes("2026-12-10T14:00:00.000Z", "2026-12-10T14:25:40.000Z"), 26);
});
