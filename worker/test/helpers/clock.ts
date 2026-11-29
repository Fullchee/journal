/** Only `Date` is faked: the handlers await real promises and the Access helper's fetch. */
export const freezeDate = (now: number) =>
  jest.useFakeTimers({
    now,
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });

/** Freezes every test in the suite at `utc` (such as "15:00", 10:00 in Toronto) on `day`. */
export function freezeEachTestAt(day: string, utc: string) {
  beforeEach(() => freezeDate(Date.parse(`${day}T${utc}:00Z`)));
  afterEach(() => jest.useRealTimers());
}
