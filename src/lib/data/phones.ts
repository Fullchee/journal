import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { PhonesBody, type Phone } from "@/core";

import { apiFetch } from "@/lib/api/api-fetch";

const PHONES_KEY = ["phones"];

/** The Phones and their Phone settings; kept on the phone, so an offline launch still rings each Alarm where it should. */
export const phonesQuery = queryOptions({
  queryKey: PHONES_KEY,
  queryFn: ({ signal }) => apiFetch("/api/phones", { signal }, PhonesBody),
  meta: { persist: true },
});

export const usePhones = () => useQuery(phonesQuery);

/** Marks this Phone seen today, so it stays on the list. */
export const registerPhone = (phone: Phone) =>
  apiFetch("/api/phones", { method: "POST", body: phone });

/** `setting` null drops the Phone setting, so that Phone rings at the Habit's time again. */
export interface PhoneSettingChange {
  habitId: string;
  device: string;
  setting: { time: string | null } | null;
}

/** Edits are online only, so a failure shows at once; the other Phone picks the change up when it next syncs. */
export function useSetPhoneSetting() {
  const client = useQueryClient();

  return useMutation({
    retry: false,
    mutationFn: (change: PhoneSettingChange) =>
      apiFetch("/api/phones/settings", { method: "PUT", body: change }),
    onSuccess: () => client.invalidateQueries({ queryKey: PHONES_KEY }),
  });
}
