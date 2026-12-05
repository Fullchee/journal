import { readPhoneBusy } from "@/lib/device-calendar/device-busy";

it("reads no phone calendar off Android, so Plan the day uses Google alone", async () => {
  await expect(readPhoneBusy("2026-12-07")).resolves.toEqual([]);
});
