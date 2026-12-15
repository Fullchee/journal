import * as z from "zod/mini";

import { isRealDate } from "./calendar";
import { CADENCES, Closeness, hasYear } from "./connections-view";
import { MAX_BODY_BYTES } from "./notes-view";

const MAX_NAME = 200;
const MAX_LABEL = 100;
const MAX_DATES = 20;
const MAX_MEETUPS = 5;
const MAX_HOW_WE_MET = 500;
const MAX_CONTACT_ID = 200;
const MAX_CIRCLES = 20;
const MAX_LINKS = 20;

const isNotBlank = (text: string) => text.trim() !== "";

const Name = z.string().check(z.maxLength(MAX_NAME), z.refine(isNotBlank));

const Label = z.string().check(z.maxLength(MAX_LABEL), z.refine(isNotBlank));

// A yearly date may leave out its year as --MM-DD; 2000 is a leap year, so Feb 29 passes.
const isMonthDay = (value: string) =>
  /^--\d{2}-\d{2}$/.test(value) && isRealDate(`2000${value.slice(1)}`);

const DateInput = z
  .object({
    label: Label,
    date: z.string().check(z.refine((date) => isRealDate(date) || isMonthDay(date))),
    yearly: z.boolean(),
  })
  .check(z.refine(({ date, yearly }) => yearly || hasYear(date)));

const PersonId = z.int().check(z.positive());

const LinkInput = z.object({ id: PersonId, label: Label });

const Links = z.array(LinkInput).check(
  z.maxLength(MAX_LINKS),
  z.refine((links) => new Set(links.map((l) => l.id)).size === links.length),
);

const Time = z.string().check(z.regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/));

const Weekday = z.int().check(z.gte(0), z.lte(6));

const MeetupTime = z.union([z.literal(""), Time]);

// A meetup's time is optional: missing or "" saves none, so meetups from before times stay valid.
const MeetupInput = z.object({
  label: Label,
  days: z.array(Weekday),
  time: z.optional(MeetupTime),
});

const fitsInRow = (text: string) => new TextEncoder().encode(text).length <= MAX_BODY_BYTES;

const isOneLine = (text: string) => !text.includes("\n");

const CADENCE_DAYS = new Set(CADENCES.map((cadence) => cadence.days));

const Cadence = z.nullable(z.number().check(z.refine((days) => CADENCE_DAYS.has(days))));

const CircleName = z
  .pipe(
    z.string(),
    z.transform((name) => name.trim()),
  )
  .check(z.refine((name) => name !== "" && name.length <= MAX_LABEL));

// Each names a Circle, made on first use; the list replaces the person's Circles.
const Circles = z.array(CircleName).check(z.maxLength(MAX_CIRCLES));

const FollowUps = z.string().check(z.refine(fitsInRow));

const HowWeMet = z.string().check(z.maxLength(MAX_HOW_WE_MET), z.refine(isOneLine));

const Meetups = z.array(MeetupInput).check(z.maxLength(MAX_MEETUPS));

const Dates = z.array(DateInput).check(z.maxLength(MAX_DATES));

// null unlinks the phone contact.
const ContactId = z.nullable(z.string().check(z.maxLength(MAX_CONTACT_ID)));

/**
 * The body of a Connection create or PATCH: every field either may send. A field left out keeps its saved value,
 * and an unknown field makes the whole change invalid.
 */
export const ConnectionChange = z.strictObject({
  name: z.optional(Name),
  closeness: z.optional(Closeness),
  circles: z.optional(Circles),
  cadenceDays: z.optional(Cadence),
  followUps: z.optional(FollowUps),
  howWeMet: z.optional(HowWeMet),
  meetups: z.optional(Meetups),
  growCloser: z.optional(z.boolean()),
  // Stamps when I answered the Grow closer prompt.
  planChecked: z.optional(z.literal(true)),
  dates: z.optional(Dates),
  contactId: z.optional(ContactId),
  // null clears who introduced us.
  metThroughId: z.optional(z.nullable(PersonId)),
  links: z.optional(Links),
});

export type ConnectionChange = z.infer<typeof ConnectionChange>;

const DraftFields = z.required(z.omit(ConnectionChange, { planChecked: true }));

/** The fields the edit form holds; saving sends them whole. */
export type ConnectionDraft = z.input<typeof DraftFields>;

/** What the new-person form sends: a typed name, or a picked contact's name, birthday and id. */
export type NewConnection = Pick<ConnectionDraft, "name" | "dates" | "contactId">;
