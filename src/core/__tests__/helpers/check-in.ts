import { blankCheckIn, type CheckIn } from "@/core/check-in-view";

/** A saved Check-in with nothing but a score; its zone follows the score, as a real one does. */
export const makeCheckIn = ({
  score = 8,
  checkedInAt = "2026-11-04T15:00:00Z",
  ...over
}: Partial<CheckIn> = {}): CheckIn => ({
  ...blankCheckIn(score, checkedInAt),
  id: 1,
  ...over,
});
