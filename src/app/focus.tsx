import { torontoDay } from "@/core";
import { useState } from "react";

import { FocusStats } from "@/components/focus-stats";
import { Screen } from "@/components/screen";

export default function Focus() {
  const [today] = useState(() => torontoDay(new Date()));

  return (
    <Screen>
      <FocusStats today={today} />
    </Screen>
  );
}
