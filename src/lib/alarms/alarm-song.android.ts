import { File, Paths } from "expo-file-system";
import { useSyncExternalStore } from "react";

import { API_BASE_URL } from "@/lib/api/config";
import { authorize } from "@/lib/auth/auth";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid, { type AlarmSoundInfo } from "../../../modules/journal-android";

/** The owner uploads the song to this key of the Attachments bucket; docs/alarm-song.md has the command. */
export const ALARM_SONG_PATH = "/api/attachments/alarm-song/song";

const OK = 200;

const FILENAME = /filename="([^"]+)"/;

const EXTENSION = /\.[^.]+$/;

const listeners = new Set<() => void>();

// `undefined` until read from the phone, then replaced by each new download.
interface SongStore {
  song: AlarmSoundInfo | null | undefined;
}

const store: SongStore = { song: undefined };

function subscribe(listener: () => void) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

function current() {
  store.song ??= JournalAndroid.alarmSong();

  return store.song;
}

/** The song a Habit can ring instead of the phone's alarm sound; `null` until one downloads. */
export const useAlarmSong = () => useSyncExternalStore(subscribe, current);

// The upload's file name, without its extension, is the title the form shows.
const titleOf = (disposition: string | null) =>
  disposition?.match(FILENAME)?.[1]?.replace(EXTENSION, "") ?? "Song";

/** Downloads the song when R2 holds new bytes and saves it to the phone, where alarms play it offline. */
export async function syncAlarmSong() {
  const etag = JournalAndroid.alarmSongEtag();
  const request = await authorize({ headers: etag === null ? {} : { "if-none-match": etag } });
  const response = await fetch(`${API_BASE_URL}${ALARM_SONG_PATH}`, request);

  // 304 keeps the saved song; 404 means none is uploaded yet.
  if (response.status !== OK) return;

  const download = new File(Paths.cache, "alarm-song");
  await download.write(await response.arrayBuffer());
  const title = titleOf(response.headers.get("content-disposition"));

  const saved = await JournalAndroid.saveAlarmSong(
    download.uri,
    title,
    response.headers.get("content-type") ?? "audio/ogg",
    response.headers.get("etag") ?? "",
  );

  download.delete();

  if (!saved) return;
  store.song = { title };

  for (const listener of listeners) listener();
}
