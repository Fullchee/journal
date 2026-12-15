import * as z from "zod/mini";

import { isRealDate } from "./calendar";
import { HabitChange, HabitId, IsoDay } from "./habit-draft";
import { TREE_ANSWERS } from "./habit-stage";
import { RESCHEDULE_CAUSES } from "./habits-view";
import { MAX_BODY_BYTES } from "./notes-view";

const MAX_NOTE = 2000;

// Daily workouts for over 13 years.
const MAX_IMPORTED_ENTRIES = 5000;

const Note = z.string().check(z.maxLength(MAX_NOTE));

const RealDate = z.string().check(z.refine(isRealDate));

// D1 rejects an oversized statement with a 500, so a long description is refused up front.
const Description = z
  .string()
  .check(z.refine((text) => new TextEncoder().encode(text).length <= MAX_BODY_BYTES));

const DurationEntry = z.object({
  date: IsoDay,
  startTime: z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)),
  minutes: z.int().check(z.gte(1), z.lte(1440)),
});

// `on: false` clears the Day; a MISSED count is a Skip, whose cause rides on it so one queued command carries both.
const Check = z.object({
  type: z.literal("check"),
  date: IsoDay,
  habit: HabitId,
  on: z.boolean(),
  count: z.optional(z.int()),
  cause: z.optional(z.enum(RESCHEDULE_CAUSES)),
  note: z.optional(Note),
});

// No `id` creates a Habit; an edit may name only the fields it changes.
const HabitEdit = z.extend(HabitChange, {
  type: z.literal("habit"),
  id: z.optional(HabitId),
  description: z.optional(Description),
});

// The answer to "Do you do this without thinking?", or Slipped on a tree.
const TreeChange = z.object({
  type: z.literal("tree"),
  habit: HabitId,
  answer: z.enum(TREE_ANSWERS),
});

const ImportedEntries = z
  .array(DurationEntry)
  .check(z.minLength(1), z.maxLength(MAX_IMPORTED_ENTRIES));

const ImportDurations = z.object({
  type: z.literal("import-durations"),
  habit: HabitId,
  entries: ImportedEntries,
});

const Reschedule = z.object({
  type: z.literal("reschedule"),
  habit: HabitId,
  to: RealDate,
  cause: z.enum(RESCHEDULE_CAUSES),
  note: z.optional(Note),
});

/**
 * POST /api/habits: one change to a Habit or its records. Installed APKs send this shape, so a field only ever
 * becomes optional, never renamed.
 */
export const HabitsRequest = z.discriminatedUnion("type", [
  Check,
  HabitEdit,
  TreeChange,
  z.object({ type: z.literal("delete-habit"), id: HabitId }),
  z.object({ type: z.literal("delete-duration"), entry: z.int() }),
  z.extend(DurationEntry, { type: z.literal("add-duration"), habit: HabitId }),
  ImportDurations,
  Reschedule,
  z.object({ type: z.literal("undo-reschedule"), habit: HabitId, to: RealDate }),
]);

/** A change as the Worker reads it, after defaults such as an Alarm's sound are filled. */
export type HabitsRequest = z.infer<typeof HabitsRequest>;

/** A change as the app sends it. */
export type HabitsRequestBody = z.input<typeof HabitsRequest>;

/** One kind of change, such as `HabitsRequestOf<"check">`. */
export type HabitsRequestOf<Type extends HabitsRequest["type"]> = Extract<
  HabitsRequest,
  { type: Type }
>;

/** The 201 reply to a `habit` change without an id: the id the Worker generated. */
export const CreatedHabit = z.object({ id: z.string() });

/** The 201 reply to `import-durations`: how many entries were new. */
export const DurationsImported = z.object({ added: z.number() });
