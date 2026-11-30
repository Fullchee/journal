import { act, renderHook } from "@testing-library/react-native";
import { AppRegistry, AppState, type AppStateStatus } from "react-native";

import { NetworkError, SignedOutError } from "@/lib/api/errors";
import { authorize, recoverFromUnauthorized, subscribeAuthStatus } from "@/lib/auth/auth";
import type { AuthStatus } from "@/lib/auth/auth-status";
import {
  defineOrcaBlockerTask,
  refreshBlockerToken,
  shareBlockerToken,
  useOrcaBlockerToken,
} from "@/lib/focus/orca-blocker.android";

// eslint-disable-next-line no-restricted-imports -- Expo local modules live outside src, where no @/ alias reaches
import JournalAndroid from "../../../../modules/journal-android";

jest.mock("@/lib/auth/auth", () => ({
  authorize: jest.fn(),
  recoverFromUnauthorized: jest.fn(() => Promise.resolve(true)),
  subscribeAuthStatus: jest.fn(() => jest.fn()),
}));

const ORIGIN = "https://journal.fullchee.workers.dev";

const native = jest.mocked(JournalAndroid);

const mockAuthorize = jest.mocked(authorize);

// Lets the hook's token share settle.
const flush = () => act(() => Promise.resolve());

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthorize.mockResolvedValue({ headers: { authorization: "Bearer a1" } });
});

describe("shareBlockerToken", () => {
  it("hands the blocker the API origin and the bearer header", async () => {
    await shareBlockerToken();

    expect(native.setBlockerAuth).toHaveBeenCalledWith(ORIGIN, "Bearer a1");
  });

  it("clears the blocker's token after a sign-out", async () => {
    mockAuthorize.mockRejectedValue(new SignedOutError());

    await shareBlockerToken();

    expect(native.setBlockerAuth).toHaveBeenCalledWith(ORIGIN, null);
  });

  it("keeps the blocker's token while offline", async () => {
    mockAuthorize.mockRejectedValue(new NetworkError(new TypeError("offline")));

    await shareBlockerToken();

    expect(native.setBlockerAuth).not.toHaveBeenCalled();
  });

  it("rethrows an unexpected failure so Sentry sees it", async () => {
    mockAuthorize.mockRejectedValue(new Error("bridge broke"));

    await expect(shareBlockerToken()).rejects.toThrow("bridge broke");
  });
});

describe("refreshBlockerToken", () => {
  it("drops the cached token before sharing a new one", async () => {
    await refreshBlockerToken();

    expect(recoverFromUnauthorized).toHaveBeenCalled();
    expect(native.setBlockerAuth).toHaveBeenCalledWith(ORIGIN, "Bearer a1");
  });
});

describe("defineOrcaBlockerTask", () => {
  it("registers the headless task BlockerTokenTask.kt starts", () => {
    const register = jest.spyOn(AppRegistry, "registerHeadlessTask").mockReturnValue(undefined);

    defineOrcaBlockerTask();

    expect(register).toHaveBeenCalledWith("OrcaBlockerToken", expect.any(Function));
    expect(register.mock.calls[0]?.[1]()).toBe(refreshBlockerToken);
  });
});

describe("useOrcaBlockerToken", () => {
  it("shares the token on open and on each return to the front", async () => {
    let onChange: ((state: AppStateStatus) => void) | undefined;
    const remove = jest.fn();
    jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
      onChange = listener;

      return { remove };
    });

    const { unmount } = await renderHook(() => useOrcaBlockerToken());
    await flush();

    expect(native.setBlockerAuth).toHaveBeenCalledTimes(1);

    onChange?.("background");
    await flush();
    expect(native.setBlockerAuth).toHaveBeenCalledTimes(1);

    onChange?.("active");
    await flush();
    expect(native.setBlockerAuth).toHaveBeenCalledTimes(2);

    await unmount();
    expect(remove).toHaveBeenCalled();
  });
});

describe("useOrcaBlockerToken on an auth change", () => {
  let announce: ((status: AuthStatus) => void) | undefined;
  const unsubscribe = jest.fn();

  beforeEach(() => {
    jest.mocked(subscribeAuthStatus).mockImplementation((listener) => {
      announce = listener;

      return unsubscribe;
    });
  });

  it("clears the blocker's token on sign-out", async () => {
    await renderHook(() => useOrcaBlockerToken());
    await flush();
    native.setBlockerAuth.mockClear();

    announce?.("signed-out");

    expect(native.setBlockerAuth).toHaveBeenCalledWith(ORIGIN, null);
  });

  it("leaves the token alone on sign-in", async () => {
    await renderHook(() => useOrcaBlockerToken());
    await flush();
    native.setBlockerAuth.mockClear();

    announce?.("signed-in");

    expect(native.setBlockerAuth).not.toHaveBeenCalled();
  });

  it("stops listening on unmount", async () => {
    const { unmount } = await renderHook(() => useOrcaBlockerToken());
    await flush();

    await unmount();

    expect(unsubscribe).toHaveBeenCalled();
  });
});
