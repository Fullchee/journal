import assert from "node:assert/strict";
import fc from "fast-check";
import {
  AMOUNTS,
  blankCheckIn,
  CheckInChange,
  draftOf,
  ENERGY,
  feelingsFor,
  patchForFields,
  PLACES,
  PLEASANTNESS,
  SELF,
  type CheckInDraft,
  type EditField,
} from "@/core";

const FIELDS: EditField[] = [
  "time",
  "zone",
  "place",
  "doing",
  "feelings",
  "note",
  "tense",
  "low",
  "tired",
];

const amount = fc.option(fc.integer({ min: 0, max: AMOUNTS.length - 1 }), { nil: null });
const part = fc.record({ id: fc.nat(), name: fc.string() });
const pleasantness = fc.constantFrom(...PLEASANTNESS);
const energy = fc.constantFrom(...ENERGY);

const instant = fc.date({
  min: new Date("2000-01-01"),
  max: new Date("2100-01-01"),
  noInvalidDate: true,
});

const quadrant = fc.tuple(pleasantness, energy);
const inControl = fc.oneof(fc.constant(SELF), part);

// What the edit popovers can hold: picked options, typed text, and a time typed only part way.
const draft: fc.Arbitrary<Partial<CheckInDraft>> = fc.record({
  when: fc.oneof(
    instant.map((d) => d.toISOString().slice(0, 16)),
    fc.constantFrom("", "2026-11-03T"),
  ),
  score: fc.integer({ min: 1, max: 8 }),
  place: fc.oneof(fc.constantFrom(...PLACES), fc.string({ maxLength: 200 })),
  doing: fc.string(),
  tense: amount,
  low: amount,
  tired: amount,
  pleasantness: fc.option(pleasantness, { nil: null }),
  feelingEnergy: fc.option(energy, { nil: null }),
  feelings: quadrant.chain(([p, e]) => fc.subarray(feelingsFor(p, e))),
  note: fc.string(),
  inControl: fc.option(inControl, { nil: null }),
  parts: fc.array(part),
});

test("every patch the edit popovers build is a change the Worker accepts", () => {
  const saved = blankCheckIn(4, "2026-11-03T19:30:00.000Z");

  fc.assert(
    fc.property(fc.subarray(FIELDS), draft, (fields, edited) => {
      const patch = patchForFields(fields, saved, { ...draftOf(saved), ...edited });

      assert.equal(CheckInChange.safeParse(patch).success, true);
    }),
  );
});
