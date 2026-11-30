import { DEVICE_NAME } from "@/core";
import * as z from "zod/mini";

export const Device = z.string().check(z.regex(DEVICE_NAME));
