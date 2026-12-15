import assert from "node:assert/strict";
import { CheckInChange, CheckInChangeRequest, NewCheckIn } from "@/core";

const CLIENT_ID = "6f1c2e0a-8b4d-4f7e-a1c3-9d2e5b7f0a41";

test.each([
  ["a detail edit", { place: "Home", tense: 2 }],
  ["a cleared row", { low: null }],
  [
    "who was in control and the Parts present",
    { inControl: "Self", parts: [{ id: 2, name: "Doer" }] },
  ],
  [
    "a whole position with its fix time",
    { latitude: 43.65, longitude: -79.38, fixedAt: "2026-11-03T14:30:00Z" },
  ],
  ["a moved time", { checkedInAt: "2026-11-03T09:00:00.000Z" }],
  ["a score", { score: 8 }],
])("CheckInChange accepts %s", (_name, change) => {
  assert.equal(CheckInChange.safeParse(change).success, true);
});

test.each([
  ["a non-string place", { place: 3 }],
  ["a place over 200 characters", { place: "x".repeat(201) }],
  ["a Tense amount above A lot", { tense: 3 }],
  ["a fractional Low amount", { low: 1.5 }],
  ["a negative Tired amount", { tired: -1 }],
  ["a pleasantness off the quadrant", { pleasantness: "Neutral" }],
  ["a feeling energy off the quadrant", { feelingEnergy: "Medium" }],
  ["a score of 0", { score: 0 }],
  ["a score of 9", { score: 9 }],
  ["a fractional score", { score: 3.5 }],
  ["an unparseable time", { checkedInAt: "yesterday-ish" }],
  ["a time over 200 characters", { checkedInAt: `2026-11-03T09:00:00Z${" ".repeat(200)}` }],
  ["a latitude without a longitude", { latitude: 43 }],
  ["a longitude without a latitude", { longitude: -79 }],
  ["a latitude past the pole", { latitude: -90.5, longitude: 0 }],
  ["a longitude past 180", { latitude: 0, longitude: 180.5 }],
  ["a bad fix time", { latitude: 43, longitude: -79, fixedAt: "soon" }],
])("CheckInChange rejects %s", (_name, change) => {
  assert.equal(CheckInChange.safeParse(change).success, false);
});

test("a PATCH names its Check-in by id, or by clientId while the server id is unknown", () => {
  assert.deepEqual(CheckInChangeRequest.parse({ id: 4, place: "Home" }), { id: 4, place: "Home" });
  assert.equal(CheckInChangeRequest.parse({ clientId: CLIENT_ID }).clientId, CLIENT_ID);
});

test("a PATCH id or clientId of the wrong type reads as missing", () => {
  const { id, clientId } = CheckInChangeRequest.parse({ id: "4", clientId: "abc" });

  assert.deepEqual([id, clientId], [undefined, undefined]);
});

test("a PATCH refuses half a position like the change it carries", () => {
  assert.equal(CheckInChangeRequest.safeParse({ id: 4, latitude: 43 }).success, false);
});

test("a new Check-in needs only a score; the note and clientId default", () => {
  assert.deepEqual(NewCheckIn.parse({ score: 5 }), { score: 5, note: "", clientId: null });
});

test.each([
  ["a score of 9", { score: 9 }],
  ["a clientId that is not a UUID", { score: 3, clientId: "abc" }],
  ["a non-string note", { score: 3, note: 4 }],
])("NewCheckIn rejects %s", (_name, body) => {
  assert.equal(NewCheckIn.safeParse(body).success, false);
});
