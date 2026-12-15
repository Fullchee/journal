import { minuteOfDay } from "@/core";

import { NavRow } from "@/components/nav-row";
import { PAGE } from "@/components/pages";

/** The Evening review opens from 5 PM, when most of the day's events have passed. */
const EVENING_MINUTE = 17 * 60;

/** Today's way into the Evening review, shown only in the evening. */
// eslint-disable-next-line eslint-react/purity, react/no-object-type-as-default-prop -- whether it is evening yet reads the clock on each render
export function EveningReviewRow({ now = new Date() }: { now?: Date }) {
  if (minuteOfDay(now) < EVENING_MINUTE) return null;

  return (
    <NavRow
      href={PAGE.eveningReview.href}
      label={PAGE.eveningReview.label}
      detail="Review today's calendar events"
    />
  );
}
