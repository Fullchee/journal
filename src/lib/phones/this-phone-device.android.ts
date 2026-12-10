import { thisPhone } from "@/lib/phones/android-phone";

export const thisPhoneDevice = (): string | null => thisPhone().device;
