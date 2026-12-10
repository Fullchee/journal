import { screen, userEvent, waitFor } from "@testing-library/react-native";

import type { PhonesBody } from "@/core";

import { PhoneSettings } from "@/components/habits/phone-settings";
import { pickOnAndroid } from "@test/android-picker";
import { fakeApi } from "@test/fake-api";
import { renderWithQuery } from "@test/query";

jest.mock("@/lib/phones/this-phone-device", () => ({ thisPhoneDevice: () => "pixel-8" }));

const ALARM = { time: "07:00", kind: "alarm", sound: "default" } as const;

const PIXEL = { device: "pixel-8", name: "Pixel 8" };
const WORK = { device: "work-phone", name: "Work phone" };

const serve = (body: PhonesBody, { fail = false } = {}) =>
  fakeApi({
    "/api/phones": () => body,
    "PUT /api/phones/settings": () => {
      if (fail) throw new Error("offline");

      return null;
    },
  });

const put = (device: string, setting: { time: string | null } | null) => ({
  path: "/api/phones/settings",
  method: "PUT",
  body: { habitId: "run", device, setting },
});

const renderRows = () => renderWithQuery(<PhoneSettings habitId="run" alarm={ALARM} />);

test("each Phone rings at the Habit's time until a Phone setting changes it", async () => {
  serve({ phones: [PIXEL, WORK], settings: [] });
  await renderRows();

  expect(await screen.findByRole("switch", { name: "Rings on Pixel 8" })).toBeChecked();
  expect(screen.getByText("Pixel 8 (This phone)")).toBeOnTheScreen();
  expect(screen.getByText("Work phone")).toBeOnTheScreen();
  expect(screen.getAllByText("The Habit's time")).toHaveLength(2);
});

test("turning a Phone off saves at once, and turning it on drops the setting", async () => {
  const { writes } = serve({
    phones: [PIXEL, WORK],
    settings: [{ habitId: "run", device: "work-phone", time: null }],
  });

  await renderRows();

  const work = await screen.findByRole("switch", { name: "Rings on Work phone" });

  expect(work).not.toBeChecked();
  expect(screen.queryByLabelText(/^Time on Work phone/)).not.toBeOnTheScreen();

  await userEvent.press(work);
  await userEvent.press(screen.getByRole("switch", { name: "Rings on Pixel 8" }));

  expect(writes).toEqual([put("work-phone", null), put("pixel-8", { time: null })]);
});

test("a new time on one Phone saves, and its own time or the reset goes back to the Habit's", async () => {
  const { writes } = serve({
    phones: [PIXEL, WORK],
    settings: [{ habitId: "run", device: "work-phone", time: "08:30" }],
  });

  await renderRows();

  pickOnAndroid(undefined, new Date(2026, 10, 6, 6, 45));
  await userEvent.press(await screen.findByLabelText(/^Time on Pixel 8/));
  pickOnAndroid(undefined, new Date(2026, 10, 6, 7, 0));
  await userEvent.press(screen.getByLabelText(/^Time on Work phone/));
  await userEvent.press(screen.getByRole("button", { name: "Use the Habit's time on Work phone" }));

  expect(writes).toEqual([
    put("pixel-8", { time: "06:45" }),
    put("work-phone", null),
    put("work-phone", null),
  ]);
});

test("a failed save says so", async () => {
  serve({ phones: [PIXEL, WORK], settings: [] }, { fail: true });
  await renderRows();

  await userEvent.press(await screen.findByRole("switch", { name: "Rings on Work phone" }));

  await waitFor(() => expect(screen.getByText("Couldn't save. Try again.")).toBeOnTheScreen());
});

test("one Phone shows no rows: its Alarm is the Habit's", async () => {
  serve({ phones: [PIXEL], settings: [] });
  const { client } = await renderRows();

  await waitFor(() => expect(client.getQueryData(["phones"])).toBeDefined());

  expect(screen.queryByText("Rings on")).not.toBeOnTheScreen();
});
