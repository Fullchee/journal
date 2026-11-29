import assert from "node:assert/strict";
import fc from "fast-check";
import { clampMinutes, csvRows, oncePerStart, type ImportedEntry } from "@/core/csv-import";

const quote = (cell: string) => `"${cell.replaceAll('"', '""')}"`;

const toCsv = (rows: string[][]) =>
  rows.map((row) => row.map((c) => quote(c)).join(",")).join("\n");

const cell = fc.string({ unit: fc.constantFrom("a", "b", " ", ",", '"', "\n", "\r", "é") });

const table = fc.array(fc.array(cell, { minLength: 1 }), { minLength: 1 });

test("csvRows reads back any quoted CSV", () => {
  fc.assert(
    fc.property(table, (rows) => {
      // A last row of one empty cell reads as the end of the file, as a trailing newline does.
      fc.pre(JSON.stringify(rows.at(-1)) !== '[""]');
      assert.deepEqual(csvRows(toCsv(rows)), rows);
    }),
  );
});

test("clampMinutes always gives whole minutes within one day", () => {
  fc.assert(
    fc.property(fc.double({ noNaN: true }), (minutes) => {
      const clamped = clampMinutes(minutes);

      assert.ok(Number.isSafeInteger(clamped));
      assert.ok(clamped >= 1 && clamped <= 1440);
    }),
  );
});

const entry: fc.Arbitrary<ImportedEntry> = fc.record({
  date: fc.constantFrom("2026-11-05", "2026-11-06"),
  startTime: fc.constantFrom("08:00", "09:30", "21:15"),
  minutes: fc.integer({ min: 1, max: 1440 }),
});

const startOf = (e: ImportedEntry) => `${e.date} ${e.startTime}`;

test("oncePerStart keeps one entry per start, sorted, from its input", () => {
  fc.assert(
    fc.property(fc.array(entry), (entries) => {
      const starts = oncePerStart(entries).map((e) => startOf(e));

      assert.deepEqual(
        starts,
        [...new Set(starts)].toSorted((a, b) => a.localeCompare(b)),
      );
      assert.equal(new Set(starts).size, new Set(entries.map((e) => startOf(e))).size);
    }),
  );
});
