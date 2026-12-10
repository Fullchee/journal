import { torontoDay } from "@/core";
import { useState } from "react";

import { FocusStats } from "@/components/focus-stats";
import { NavRow } from "@/components/nav-row";
import { Screen } from "@/components/screen";

export default function Focus() {
  const [today] = useState(() => torontoDay(new Date()));

  return (
    <Screen>
      <NavRow
        href="/focus/day"
        label="Day timeline"
        detail="Today's Sections, Breaks and events by the hour"
      />
      <FocusStats today={today} />
    </Screen>
  );
}
