import type { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react-native";

import { useCheckInParts } from "@/lib/data/check-ins";
import { createQueryClient } from "@/lib/data/query-client";

import { fakeApi, reply } from "@test/fake-api";
import { queryWrapper } from "@test/query";

let client: QueryClient;

beforeEach(() => {
  client = createQueryClient();
  client.mount();
});

afterEach(() => {
  client.unmount();
  client.clear();
});

const part = (id: number, name: string, retired = false) => ({
  id,
  name,
  role: "unknown",
  wants: "",
  fears: "",
  feltIn: "",
  description: "",
  retired,
  createdAt: "2026-11-10T00:00:00.000Z",
  recentCheckIns: 0,
});

it("offers no Part until the Parts load", async () => {
  fakeApi({ "/api/parts": reply(new Error("offline")) });

  const { result } = await renderHook(() => useCheckInParts(), {
    wrapper: queryWrapper({ client }),
  });

  await waitFor(() => expect(result.current).toEqual([]));
});

it("offers the active Parts by reference, but no retired Part", async () => {
  fakeApi({
    "/api/parts": reply({
      parts: [part(1, "Doer"), part(2, "Critic", true), part(3, "Child")],
    }),
  });

  const { result } = await renderHook(() => useCheckInParts(), {
    wrapper: queryWrapper({ client }),
  });

  await waitFor(() =>
    expect(result.current).toEqual([
      { id: 1, name: "Doer" },
      { id: 3, name: "Child" },
    ]),
  );
});
