import type { Busy } from "@/core";

/** Phone calendars are read in the Android app only (device-busy.android.ts). */
export const readPhoneBusy = (_day: string): Promise<Busy[]> => Promise.resolve([]);
