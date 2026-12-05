import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";

/**
 * A tab screen stays mounted after you leave it, so its day is read again on each focus.
 * `dayAt` must be stable: a module-level function such as `torontoDay`.
 */
export function useFocusDay(dayAt: (now: Date) => string): string {
  const [day, setDay] = useState(() => dayAt(new Date()));

  useFocusEffect(useCallback(() => setDay(dayAt(new Date())), [dayAt]));

  return day;
}
