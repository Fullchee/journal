import { getCalendars, listEvents } from "expo-calendar";
import { PermissionsAndroid } from "react-native";

import { deviceBusy, isoAt, shiftDay, type Busy } from "@/core";

/**
 * The Toronto Day's busy times from every calendar on the phone, asking for read access on first use.
 * Never throws: a denial or a failed read leaves Plan the day on Google's busy times alone.
 */
export async function readPhoneBusy(day: string): Promise<Busy[]> {
  try {
    // expo-calendar's own request also asks for write access, which the app blocks.
    const access = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CALENDAR);

    if (access !== PermissionsAndroid.RESULTS.GRANTED) return [];

    const start = new Date(isoAt(day));
    const end = new Date(isoAt(shiftDay(day, 1)));

    return deviceBusy(await listEvents(await getCalendars(), start, end));
  } catch {
    return [];
  }
}
