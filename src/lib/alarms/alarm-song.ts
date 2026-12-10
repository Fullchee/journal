// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import type { AlarmSoundInfo } from "../../../modules/journal-android";

/** Alarms ring in the Android app only, so elsewhere there's no song to ring. */
export const useAlarmSong = (): AlarmSoundInfo | null => null;

export async function syncAlarmSong() {
  // Nothing to download off Android.
}
