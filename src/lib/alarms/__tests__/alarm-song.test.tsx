import { act, renderHook } from "@testing-library/react-native";

import { ALARM_SONG_PATH, syncAlarmSong, useAlarmSong } from "@/lib/alarms/alarm-song.android";
import {
  syncAlarmSong as syncOffAndroid,
  useAlarmSong as useOffAndroid,
} from "@/lib/alarms/alarm-song";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../../modules/journal-android";

interface MockFile {
  uri: string;
  write: jest.Mock;
  delete: jest.Mock;
}

const mockFiles: MockFile[] = [];

jest.mock("expo-file-system", () => ({
  Paths: { cache: "file:///cache/" },
  File: jest.fn((directory: string, name: string) => {
    const file = { uri: `${directory}${name}`, write: jest.fn(), delete: jest.fn() };
    mockFiles.push(file);

    return file;
  }),
}));

jest.mock("@/lib/auth/auth", () => ({
  authorize: (init: RequestInit) => Promise.resolve(init),
}));

const fetchSpy = jest.spyOn(globalThis, "fetch");

const opus = (headers: Record<string, string>) =>
  new Response(new Blob(["opus-bytes"]), { status: 200, headers });

beforeEach(() => {
  jest.clearAllMocks();
  mockFiles.length = 0;
});

test("off Android there is no song to ring or download", async () => {
  expect(useOffAndroid()).toBeNull();
  await expect(syncOffAndroid()).resolves.toBeUndefined();
});

// The module reads the phone once, so the tests below run in order from this saved song.
test("shows the song the phone already saved", async () => {
  jest.mocked(JournalAndroid.alarmSong).mockReturnValueOnce({ title: "Evening Song" });

  const { result } = await renderHook(() => useAlarmSong());

  expect(result.current).toEqual({ title: "Evening Song" });
});

test("a phone that can't save a new song keeps the saved one", async () => {
  jest.mocked(JournalAndroid.saveAlarmSong).mockResolvedValueOnce(false);
  fetchSpy.mockResolvedValue(opus({ "content-type": "audio/ogg" }));
  const { result } = await renderHook(() => useAlarmSong());

  await act(() => syncAlarmSong());

  expect(result.current).toEqual({ title: "Evening Song" });
});

test("downloads a new song, saves it to the phone and shows it", async () => {
  fetchSpy.mockResolvedValue(
    opus({
      "content-type": "audio/ogg",
      "content-disposition": 'attachment; filename="Morning Song.opus"',
      etag: '"v2"',
    }),
  );
  const { result } = await renderHook(() => useAlarmSong());

  await act(() => syncAlarmSong());

  expect(fetchSpy.mock.calls[0]?.[0]).toMatch(new RegExp(`${ALARM_SONG_PATH}$`));
  expect(JournalAndroid.saveAlarmSong).toHaveBeenCalledWith(
    "file:///cache/alarm-song",
    "Morning Song",
    "audio/ogg",
    '"v2"',
  );
  expect(mockFiles[0]?.write).toHaveBeenCalledTimes(1);
  expect(mockFiles[0]?.delete).toHaveBeenCalledTimes(1);
  expect(result.current).toEqual({ title: "Morning Song" });
});

test("an upload without a name, type or ETag still saves", async () => {
  const bare = opus({});
  bare.headers.delete("content-type");
  fetchSpy.mockResolvedValue(bare);

  await syncAlarmSong();

  expect(JournalAndroid.saveAlarmSong).toHaveBeenCalledWith(
    "file:///cache/alarm-song",
    "Song",
    "audio/ogg",
    "",
  );
});

test("asks R2 only for bytes newer than the saved song", async () => {
  jest.mocked(JournalAndroid.alarmSongEtag).mockReturnValueOnce('"v1"');
  fetchSpy.mockResolvedValue(new Response(null, { status: 304 }));

  await syncAlarmSong();

  expect(new Headers(fetchSpy.mock.calls[0]?.[1]?.headers).get("if-none-match")).toBe('"v1"');
  expect(JournalAndroid.saveAlarmSong).not.toHaveBeenCalled();
});
