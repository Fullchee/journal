import {
  isMinutes,
  KINDS,
  RECORD_STYLES,
  type DraftEntry,
  type DraftOneOff,
  type LogDraft,
  type LogEntry,
  type NewHabit,
} from "@/core";
import * as z from "zod/mini";
import { readEntry, readTime, valueOf } from "./log-entry";
import { ASK_AGAIN, dayInWords, isDueDate, type LogContext } from "./log-plan";
import type { ModelCreate, ModelItem, ModelOneOff, ModelReply } from "./log-thread";

// A new `duration` Habit needs a bar; an hour is a guess the owner can edit on the Habit page.
const DEFAULT_TARGET_MINUTES = 60;
const MAX_NAME = 200;

const UNCLEAR: LogDraft = { type: "unclear", text: ASK_AGAIN.text };

// The owner fills any field the form leaves empty, so a field that doesn't check out is dropped, not asked about.
function fieldsOf(item: ModelItem, ctx: LogContext): LogEntry {
  const reading = readEntry(item, ctx);
  const date = valueOf(reading.date);
  const startTime = valueOf(reading.start_time);
  const minutes = valueOf(reading.minutes);

  return {
    ...(date !== undefined && { date }),
    ...(startTime !== undefined && { start_time: startTime }),
    ...(minutes !== undefined && { minutes }),
    ...(reading.count !== undefined && { count: reading.count }),
    ...(reading.note !== "" && { note: reading.note }),
  };
}

const knownId = (id: string | undefined, ctx: LogContext) =>
  ctx.habits.find((habit) => habit.id === id)?.id ?? null;

function entriesDraft(items: ModelReply["log"], ctx: LogContext): LogDraft {
  const entries: DraftEntry[] = (items ?? [])
    .filter((item) => item !== null)
    .map((item) => ({ habit: knownId(item.habit, ctx), ...fieldsOf(item, ctx) }));

  return entries.length > 0 ? { type: "entries", entries } : UNCLEAR;
}

const isOneOf = <Value extends string>(
  list: readonly Value[],
  value: string | undefined,
): value is Value => list.some((entry) => entry === value);

const Weekdays = z.array(z.int().check(z.gte(0), z.lte(6))).check(z.minLength(1));

const WeeklyCount = z.int().check(z.gte(1), z.lte(7));

type Schedule = Pick<NewHabit, "target_type" | "target_count" | "target_days">;

// The owner confirms every guess, so a missing or broken schedule falls back to daily rather than asking.
function scheduleOf({
  target_type: type,
  target_count: count,
  target_days: days,
}: ModelCreate): Schedule {
  const weekly = WeeklyCount.safeParse(count).data;

  if (type === "weekly" && weekly !== undefined)
    return { target_type: type, target_count: weekly, target_days: [] };
  const weekdays = Weekdays.safeParse(days).data;

  if (type === "days" && weekdays !== undefined)
    return {
      target_type: type,
      target_count: 7,
      target_days: [...new Set(weekdays)].toSorted((a, b) => a - b),
    };

  return { target_type: "daily", target_count: 7, target_days: [] };
}

/** A new Habit the model proposed, with every field checked; the owner confirms it in the form before it is made. */
function createDraft(create: ModelCreate | null | undefined, ctx: LogContext): LogDraft | null {
  if (create === null || create === undefined) return null;
  const { name, kind, record, target_minutes: target } = create;

  if (
    name === undefined ||
    name.trim() === "" ||
    name.length > MAX_NAME ||
    !isOneOf(KINDS, kind) ||
    !isOneOf(RECORD_STYLES, record)
  )
    return null;

  return {
    type: "create",
    habit: {
      name: name.trim(),
      kind,
      record,
      target_minutes: isMinutes(target) ? target : DEFAULT_TARGET_MINUTES,
      ...scheduleOf(create),
    },
    entry: fieldsOf(create, ctx),
  };
}

/** Only the fields the model gave, so they override the proposed Habit's own entry fields. */
function givenFields({ date, start_time, minutes, count, note }: ModelItem): ModelItem {
  return {
    ...(date !== undefined && { date }),
    ...(start_time !== undefined && { start_time }),
    ...(minutes !== undefined && { minutes }),
    ...(count !== undefined && { count }),
    ...(note !== undefined && { note }),
  };
}

const present = <Value>(list: (Value | null)[] | undefined) =>
  (list ?? []).filter((value): value is Value => value !== null);

/** Candidate ids, from `habits` or, when the model ignores the prompt, ids it put in `options`. */
const candidateIds = ({ habits, options }: ModelReply) =>
  [...present(habits), ...present(options)].map((id) => id.trim().toLowerCase());

function chooseDraft(reply: ModelReply, ctx: LogContext): LogDraft {
  const entry = reply.entry ?? {};

  const habit = candidateIds(reply)
    .map((id) => knownId(id, ctx))
    .find((id) => id !== null);

  if (habit !== undefined)
    return { type: "entries", entries: [{ habit, ...fieldsOf(entry, ctx) }] };

  const created = reply.create
    ? createDraft({ ...reply.create, ...givenFields(entry) }, ctx)
    : null;

  if (created) return created;
  const { question = "" } = reply;

  return question.trim() === "" ? UNCLEAR : { type: "unclear", text: question };
}

/** The model's One-off with every field checked; a missing or past date is left out, so the owner is asked which day. */
function readOneOff(model: ModelOneOff | null | undefined, today: string): DraftOneOff | null {
  if (model === null || model === undefined) return null;
  const { name, date, time } = model;

  if (name === undefined || name.trim() === "" || name.length > MAX_NAME) return null;
  const clock = time === undefined ? null : readTime(time);

  return {
    name: name.trim(),
    ...(isDueDate(date, today) && { date }),
    usual_when: clock ?? "",
  };
}

function oneOffDraft(model: ModelOneOff | null | undefined, { today }: LogContext): LogDraft {
  const oneOff = readOneOff(model, today);

  if (oneOff === null) return UNCLEAR;
  const { name, date } = oneOff;

  return {
    type: "one-off",
    one_off: oneOff,
    text: date === undefined ? `Which day is ${name}?` : `${name} on ${dayInWords(date)}.`,
  };
}

/** The model's reply as a form the owner edits before saving; it is untrusted, so only checked fields reach the form. */
export function draftOf(reply: ModelReply | null, ctx: LogContext): LogDraft {
  if (reply === null) return UNCLEAR;

  switch (reply.action) {
    case "log": {
      return entriesDraft(reply.log, ctx);
    }

    case "ask": {
      return chooseDraft(reply, ctx);
    }

    case "create": {
      return createDraft(reply.create, ctx) ?? UNCLEAR;
    }

    case "one-off": {
      return oneOffDraft(reply.one_off, ctx);
    }

    case undefined: {
      return UNCLEAR;
    }
  }
}
