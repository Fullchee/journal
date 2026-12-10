import { act, renderHook } from "@testing-library/react-native";

import { useConfirmReview } from "@/lib/data/evening-review";
import { useSaveClose } from "@/lib/data/period-close";
import { createQueryClient } from "@/lib/data/query-client";
import { reviewStatusQuery } from "@/lib/data/review-status";
import { useSaveRetro } from "@/lib/data/weekly-review";

import { fakeApi } from "@test/fake-api";
import { queryWrapper } from "@test/query";

const PERIODS = ["2026", "2026-Q4", "2026-W50", "2026-12-10"];

// Each hook returns its save; a write with no route answers undefined.
function useCloseTheDay() {
  const { mutateAsync } = useConfirmReview();

  return async () => {
    await mutateAsync({ day: "2026-12-10", answers: [] });
  };
}

function useWeeklyRetro() {
  const { mutateAsync } = useSaveRetro();

  return async () => {
    await mutateAsync({ week: "2026-W50", body: "Retro", id: 3 });
  };
}

function useCloseTheQuarter() {
  const { mutateAsync } = useSaveClose("quarter", "2026-Q4");

  return async () => {
    await mutateAsync({ arc: "", answer: "", moves: [] });
  };
}

const SAVES = [
  ["Close the day", useCloseTheDay],
  ["the Weekly retro", useWeeklyRetro],
  ["Close the quarter", useCloseTheQuarter],
] as const;

test.each(SAVES)("saving %s marks the review status stale", async (_name, useSave) => {
  fakeApi({ "PUT /api/close/quarter/2026-Q4": () => ({ id: 1, body: "" }) });
  const client = createQueryClient();
  const { queryKey } = reviewStatusQuery(PERIODS);

  client.setQueryData(queryKey, { done: [] });

  const { result } = await renderHook(useSave, { wrapper: queryWrapper({ client }) });

  await act(() => result.current());

  expect(client.getQueryState(queryKey)?.isInvalidated).toBe(true);
});
