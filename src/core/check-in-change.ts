import * as z from "zod/mini";

import { AMOUNTS } from "./check-in-mood";
import { CheckIn } from "./check-in-view";
import { ClientId } from "./client-id";

const MAX_SHORT = 200;

const Place = z.string().check(z.maxLength(MAX_SHORT));

const Id = z.optional(z.int());

const OptionalClientId = z.optional(ClientId);

/** Score 1-8 runs Storm to Sun (matches the check_ins CHECK). */
export const Score = z.int().check(z.gte(1), z.lte(8));

// Tense, Low and Tired are 0 None, 1 Some, 2 A lot (matches the check_ins CHECK).
const Amount = z.nullable(z.int().check(z.gte(0), z.lte(AMOUNTS.length - 1)));

/** Matches the check_ins CHECKs on latitude and longitude. */
export const Latitude = z.number().check(z.gte(-90), z.lte(90));

export const Longitude = z.number().check(z.gte(-180), z.lte(180));

/** A timestamp the Worker can read with Date.parse. */
export const Instant = z.string().check(
  z.maxLength(MAX_SHORT),
  z.refine((at) => !Number.isNaN(Date.parse(at))),
);

/**
 * The detail edits a Check-in can take. Exact optionals: a patch names only the fields it changes,
 * and stored ones went through JSON, which drops undefined.
 */
const CheckInPatch = z.object({
  score: z.exactOptional(Score),
  place: z.exactOptional(Place),
  doing: z.exactOptional(CheckIn.shape.doing),
  tense: z.exactOptional(Amount),
  low: z.exactOptional(Amount),
  tired: z.exactOptional(Amount),
  pleasantness: z.exactOptional(CheckIn.shape.pleasantness),
  feelingEnergy: z.exactOptional(CheckIn.shape.feelingEnergy),
  thought: z.exactOptional(CheckIn.shape.thought),
  inControl: z.exactOptional(CheckIn.shape.inControl),
  parts: z.exactOptional(CheckIn.shape.parts),
  note: z.exactOptional(CheckIn.shape.note),
  checkedInAt: z.exactOptional(Instant),
});

export type CheckInPatch = z.infer<typeof CheckInPatch>;

const CHANGE_FIELDS = {
  ...CheckInPatch.shape,
  latitude: z.exactOptional(Latitude),
  longitude: z.exactOptional(Longitude),
  // When the GPS fix was taken; a position queued offline replays hours later.
  fixedAt: z.exactOptional(Instant),
};

// A position is one reading, so half of it is never saved.
const wholePosition = z.refine<{ latitude?: number; longitude?: number }>(
  ({ latitude, longitude }) => (latitude === undefined) === (longitude === undefined),
);

/** A patch plus where the phone was: what one queued Check-in change carries. */
export const CheckInChange = z.object(CHANGE_FIELDS).check(wholePosition);

export type CheckInChange = z.infer<typeof CheckInChange>;

/**
 * PATCH /api/check-ins: a CheckInChange and the Check-in it names. An offline client may not know the server id yet,
 * so it names the Check-in by the `clientId` it created it with; an `id` of the wrong type falls back to it.
 */
export const CheckInChangeRequest = z
  .object({
    ...CHANGE_FIELDS,
    id: z.catch(Id, undefined),
    clientId: z.catch(OptionalClientId, undefined),
  })
  .check(wholePosition);

export type CheckInChangeRequest = z.infer<typeof CheckInChangeRequest>;

/**
 * POST /api/check-ins. The journal skill sends only a score; `clientId` makes a replayed create idempotent.
 * The Worker stamps the save time, so a late replay corrects it with a PATCH.
 */
export const NewCheckIn = z.object({
  score: Score,
  note: z._default(z.string(), ""),
  clientId: z._default(z.nullable(ClientId), null),
});
