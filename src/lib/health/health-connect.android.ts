import storage from "expo-sqlite/kv-store";
import {
  SdkAvailabilityStatus,
  getSdkStatus,
  initialize,
  readRecords,
  type ReadRecordsOptions,
  type RecordType,
} from "react-native-health-connect";
import type * as z from "zod/mini";

// Health Connect ships with Android 14+, and is a Play Store app before that, so it may be missing or outdated.
export const ready = async () =>
  (await getSdkStatus()) === SdkAvailabilityStatus.SDK_AVAILABLE && initialize();

export type Granted = readonly { accessType: string; recordType: string }[];

export const canRead = (type: RecordType, granted: Granted) =>
  granted.some(({ accessType, recordType }) => accessType === "read" && recordType === type);

/** Every record of one type that one app wrote in the time range, across all of Health Connect's pages. */
export async function readAll(
  recordType: RecordType,
  { origin, timeRange }: { origin: string; timeRange: ReadRecordsOptions["timeRangeFilter"] },
) {
  const records: unknown[] = [];
  let pageToken: string | undefined;

  do {
    const page = await readRecords(recordType, {
      timeRangeFilter: timeRange,
      dataOriginFilter: [origin],
      ...(pageToken !== undefined && { pageToken }),
    });

    records.push(...page.records);
    pageToken = page.pageToken === "" ? undefined : page.pageToken;
  } while (pageToken !== undefined);

  return records;
}

/** A phone's links, one per name under `key(name)`; a stored link the schema rejects reads as none. */
export function linkStore<Name, Link>(schema: z.ZodMiniType<Link>, key: (name: Name) => string) {
  const parse = (text: string) => {
    try {
      return schema.safeParse(JSON.parse(text)).data ?? null;
    } catch {
      return null;
    }
  };

  return {
    get: async (name: Name) => {
      const text = await storage.getItem(key(name));

      return text === null ? null : parse(text);
    },
    set: (name: Name, link: Link) => storage.setItem(key(name), JSON.stringify(link)),
    remove: (name: Name) => storage.removeItem(key(name)),
  };
}

interface InFlightRead {
  current: Promise<void> | null;
}

/**
 * The app coming to the front mid-read would read the same records twice, so a call during a read shares it. A
 * failed read settles quietly: each auto-log keeps its read time until a write succeeds, so the next open retries.
 */
export function oneReadAtATime<Args extends unknown[]>(read: (...args: Args) => Promise<void>) {
  const reading: InFlightRead = { current: null };

  const settle = async (args: Args) => {
    try {
      await read(...args);
    } catch {
      // Offline or a Health Connect hiccup.
    } finally {
      reading.current = null;
    }
  };

  return (...args: Args) => {
    reading.current ??= settle(args);

    return reading.current;
  };
}
