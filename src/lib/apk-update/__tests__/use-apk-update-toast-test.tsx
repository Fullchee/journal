import { Toaster } from "@/ui";
import { act, render, renderHook, screen, userEvent } from "@testing-library/react-native";
import type { DownloadOptions } from "expo-file-system";
import type { IntentLauncherParams } from "expo-intent-launcher";
import { AppState, Linking, type AppStateStatus } from "react-native";

import { useApkUpdateToast } from "@/lib/apk-update/use-apk-update-toast.android";
import { useApkUpdateToast as useWebApkUpdateToast } from "@/lib/apk-update/use-apk-update-toast";

interface MockUpdates {
  isEnabled: boolean;
  runtimeVersion: string | null;
}

const mockUpdates: MockUpdates = {
  isEnabled: true,
  runtimeVersion: "installed-fingerprint",
};

jest.mock("expo-updates", () => ({
  get isEnabled() {
    return mockUpdates.isEnabled;
  },
  get runtimeVersion() {
    return mockUpdates.runtimeVersion;
  },
}));

const mockApk = {
  contentUri: "content://dev.fullchee.journal.FileSystemFileProvider/cached_expo_files/journal.apk",
};

interface MockDestination {
  uri: string;
}

const mockDownload = jest.fn<Promise<typeof mockApk>, [string, MockDestination, DownloadOptions]>();

jest.mock("expo-file-system", () => ({
  Paths: { cache: "file:///cache/" },
  File: Object.assign(
    jest.fn((directory: string, name: string) => ({ uri: `${directory}${name}` })),
    {
      downloadFileAsync: (url: string, destination: MockDestination, options: DownloadOptions) =>
        mockDownload(url, destination, options),
    },
  ),
}));

const mockStartActivity = jest.fn<
  Promise<{ resultCode: number }>,
  [string, IntentLauncherParams]
>();

jest.mock("expo-intent-launcher", () => ({
  startActivityAsync: (action: string, params: IntentLauncherParams) =>
    mockStartActivity(action, params),
}));

const fetchSpy = jest.spyOn(globalThis, "fetch");
const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);

const MESSAGE = "A new version of Journal is ready to install.";

function latestRelease(body: string, status = 200) {
  fetchSpy.mockResolvedValue(new Response(body, { status }));
}

function App() {
  useApkUpdateToast();

  return <Toaster bottomOffset={80} />;
}

async function launch() {
  await render(<App />);
  // Let the fetch and its body settle.
  await act(() => Promise.resolve());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockStartActivity.mockResolvedValue({ resultCode: 0 });
  AppState.currentState = "active";
  mockUpdates.isEnabled = true;
  mockUpdates.runtimeVersion = "installed-fingerprint";
});

afterEach(async () => {
  await act(() => jest.runOnlyPendingTimers());
});

const INSTALLER = [
  "android.intent.action.VIEW",
  { data: mockApk.contentUri, type: "application/vnd.android.package-archive", flags: 1 },
];

/** Holds the download until the test calls `resolve` or `reject`; `options()` exposes `onProgress` and `signal`. */
function holdDownload() {
  const download = Promise.withResolvers<typeof mockApk>();
  let options: DownloadOptions = {};

  mockDownload.mockImplementation((_url, _destination, downloadOptions) => {
    options = downloadOptions;

    return download.promise;
  });

  return { ...download, options: () => options };
}

async function pressInstall() {
  latestRelease("new-fingerprint\n");
  await launch();
  await userEvent.press(await screen.findByRole("button", { name: "Install" }));
}

it("offers the latest APK when its native code differs, and installs it without a browser", async () => {
  mockDownload.mockResolvedValue(mockApk);
  latestRelease("new-fingerprint\n");
  await launch();

  expect(fetchSpy).toHaveBeenCalledWith(
    "https://github.com/Fullchee/journal/releases/latest/download/runtime-version.txt",
  );
  await userEvent.press(await screen.findByRole("button", { name: "Install" }));

  expect(mockDownload).toHaveBeenCalledWith(
    "https://github.com/Fullchee/journal/releases/latest/download/journal.apk",
    { uri: "file:///cache/journal.apk" },
    expect.objectContaining({ idempotent: true }),
  );
  expect(mockStartActivity).toHaveBeenCalledWith(...INSTALLER);
  expect(screen.queryByText(MESSAGE)).not.toBeOnTheScreen();
});

it("reopens the installer from the finished download", async () => {
  mockDownload.mockResolvedValue(mockApk);
  await pressInstall();

  expect(await screen.findByText("The new version of Journal is downloaded.")).toBeOnTheScreen();
  mockStartActivity.mockClear();
  await userEvent.press(screen.getByRole("button", { name: "Install" }));

  expect(mockStartActivity).toHaveBeenCalledWith(...INSTALLER);
  expect(mockDownload).toHaveBeenCalledTimes(1);
});

it("keeps the downloaded toast until the owner comes back from the installer", async () => {
  mockDownload.mockResolvedValue(mockApk);
  await pressInstall();

  await act(() => jest.advanceTimersByTime(60_000));

  expect(screen.getByText("The new version of Journal is downloaded.")).toBeOnTheScreen();
});

it("opens the installer once Journal is back on screen when the download ends in the background", async () => {
  const appState = { change: jest.fn<undefined, [AppStateStatus]>(), remove: jest.fn() };
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appState.change.mockImplementation((state) => {
      listener(state);
    });

    return { remove: appState.remove };
  });
  const download = holdDownload();
  await pressInstall();

  AppState.currentState = "background";
  download.resolve(mockApk);
  await act(() => Promise.resolve());
  await act(() => appState.change("inactive"));
  expect(mockStartActivity).not.toHaveBeenCalled();

  await act(() => appState.change("active"));
  expect(mockStartActivity).toHaveBeenCalledWith(...INSTALLER);
  expect(appState.remove).toHaveBeenCalled();
});

it("falls back to the browser when the installer won't open", async () => {
  mockDownload.mockResolvedValue(mockApk);
  mockStartActivity.mockRejectedValue(new Error("E_ACTIVITY_ALREADY_STARTED"));
  await pressInstall();

  await act(() => Promise.resolve());

  expect(openURL).toHaveBeenCalledWith(
    "https://github.com/Fullchee/journal/releases/latest/download/journal.apk",
  );
});

it("shows the download's progress in steps of ten percent", async () => {
  const download = holdDownload();
  await pressInstall();

  expect(screen.getByText("Downloading Journal…")).toBeOnTheScreen();

  await act(() => download.options().onProgress?.({ bytesWritten: 25, totalBytes: 100 }));
  expect(screen.getByText("Downloading Journal… 20%")).toBeOnTheScreen();

  await act(() => download.options().onProgress?.({ bytesWritten: 29, totalBytes: 100 }));
  await act(() => download.options().onProgress?.({ bytesWritten: 5, totalBytes: -1 }));
  expect(screen.getByText("Downloading Journal… 20%")).toBeOnTheScreen();

  await act(() => download.options().onProgress?.({ bytesWritten: 31, totalBytes: 100 }));
  await act(() => jest.advanceTimersByTime(60_000));
  expect(screen.getByText("Downloading Journal… 30%")).toBeOnTheScreen();

  download.resolve(mockApk);
  await act(() => Promise.resolve());
});

it("cancels the download and stays quiet after", async () => {
  const download = holdDownload();
  await pressInstall();

  await userEvent.press(screen.getByRole("button", { name: "Cancel" }));

  expect(download.options().signal?.aborted).toBe(true);
  await act(() => download.options().onProgress?.({ bytesWritten: 50, totalBytes: 100 }));
  download.reject(new DOMException("Aborted", "AbortError"));
  await act(() => Promise.resolve());

  expect(screen.queryByText(/Downloading Journal/)).not.toBeOnTheScreen();
  expect(screen.queryByText(/couldn't download/)).not.toBeOnTheScreen();
  expect(mockStartActivity).not.toHaveBeenCalled();
});

it("offers to retry a failed download", async () => {
  mockDownload
    .mockRejectedValueOnce(new Error("Network request failed"))
    .mockResolvedValue(mockApk);
  await pressInstall();

  expect(await screen.findByText("Journal couldn't download the new version.")).toBeOnTheScreen();
  await userEvent.press(screen.getByRole("button", { name: "Try again" }));

  expect(mockDownload).toHaveBeenCalledTimes(2);
  expect(mockStartActivity).toHaveBeenCalledWith(...INSTALLER);
});

it("stays quiet when the latest APK has this one's native code", async () => {
  latestRelease("installed-fingerprint\n");
  await launch();

  expect(screen.queryByText(MESSAGE)).not.toBeOnTheScreen();
});

it("stays quiet when the latest release has no runtime version", async () => {
  latestRelease("Not Found", 404);
  await launch();

  expect(screen.queryByText(MESSAGE)).not.toBeOnTheScreen();
});

it("stays quiet offline", async () => {
  fetchSpy.mockRejectedValue(new TypeError("Network request failed"));
  await launch();

  expect(screen.queryByText(MESSAGE)).not.toBeOnTheScreen();
});

it.each([
  ["a development build", { isEnabled: false, runtimeVersion: "installed-fingerprint" }],
  ["a build without a runtime version", { isEnabled: true, runtimeVersion: null }],
])("skips the check in %s", async (_name, updates) => {
  Object.assign(mockUpdates, updates);
  await launch();

  expect(fetchSpy).not.toHaveBeenCalled();
});

it("does nothing off Android", async () => {
  await renderHook(useWebApkUpdateToast);

  expect(fetchSpy).not.toHaveBeenCalled();
});
