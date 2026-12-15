import assert from "node:assert/strict";
import { ConnectionChange } from "@/core";

test.each([
  [
    "a whole person",
    {
      name: "Sam",
      closeness: "friend",
      circles: ["Mahjong"],
      cadenceDays: 30,
      followUps: "- Ask about the move",
      howWeMet: "dragon boat, 2024",
      meetups: [{ label: "Dragon boat", days: [3, 5], time: "18:30" }],
      growCloser: true,
      planChecked: true,
      dates: [{ label: "Birthday", date: "1990-11-20", yearly: true }],
      contactId: "42",
      metThroughId: 7,
      links: [{ id: 3, label: "partner" }],
    },
  ],
  ["a yearly date with no year", { dates: [{ label: "Birthday", date: "--02-29", yearly: true }] }],
  ["a meetup with an empty time", { meetups: [{ label: "Dragon boat", days: [3], time: "" }] }],
  ["cleared fields", { cadenceDays: null, contactId: null, metThroughId: null }],
])("ConnectionChange accepts %s", (_name, change) => {
  assert.equal(ConnectionChange.safeParse(change).success, true);
});

test.each([
  ["a blank name", { name: " " }],
  ["a name over 200 characters", { name: "x".repeat(201) }],
  ["a grow-closer flag that isn't true or false", { growCloser: 1 }],
  ["the old reach-out stamp, now an Interaction", { contacted: true }],
  ["how we met over two lines", { howWeMet: "work\nthen climbing" }],
  ["how we met over 500 characters", { howWeMet: "x".repeat(501) }],
  ["follow-ups too long for a row", { followUps: "x".repeat(90_001) }],
  ["an unknown cadence", { cadenceDays: 3 }],
  ["family as a closeness", { closeness: "family" }],
  ["the old circle field", { circle: "close" }],
  ["a blank Circle name", { circles: [" "] }],
  ["a Circle name over 100 characters", { circles: ["x".repeat(101)] }],
  ["an invalid date", { dates: [{ label: "Birthday", date: "1990-02-30", yearly: true }] }],
  [
    "a month that doesn't exist",
    { dates: [{ label: "Birthday", date: "1990-13-01", yearly: true }] },
  ],
  ["a yearless one-off date", { dates: [{ label: "Party", date: "--11-20", yearly: false }] }],
  [
    "a yearless day that doesn't exist",
    { dates: [{ label: "Birthday", date: "--02-30", yearly: true }] },
  ],
  ["a date with no label", { dates: [{ label: " ", date: "1990-11-20", yearly: true }] }],
  ["an unknown field", { nickname: "S" }],
  ["a contact id over 200 characters", { contactId: "x".repeat(201) }],
  ["a weekday past Saturday", { meetups: [{ label: "Dragon boat", days: [7] }] }],
  ["a meetup with no label", { meetups: [{ label: " ", days: [3] }] }],
  [
    "a meetup time past midnight",
    { meetups: [{ label: "Dragon boat", days: [3], time: "24:00" }] },
  ],
  ["a met-through id that isn't a person id", { metThroughId: 0 }],
  [
    "two links to the same person",
    {
      links: [
        { id: 3, label: "partner" },
        { id: 3, label: "wife" },
      ],
    },
  ],
  ["a link with no label", { links: [{ id: 3, label: " " }] }],
])("ConnectionChange rejects %s", (_name, change) => {
  assert.equal(ConnectionChange.safeParse(change).success, false);
});

test("ConnectionChange trims each Circle name", () => {
  assert.deepEqual(ConnectionChange.parse({ circles: [" Mahjong "] }).circles, ["Mahjong"]);
});
