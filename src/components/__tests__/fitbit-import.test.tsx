import { act, fireEvent, screen, userEvent, waitFor } from "@testing-library/react-native";
import type { FitbitRule, RecordStyle } from "@/core";

import { FitbitHabits, FitbitImport } from "@/components/habits/fitbit-import";
import type { LinkResult } from "@/lib/health/health-connect-auto-log";
import type {
  FitbitAutoLog,
  FitbitLink,
  FitbitLinks,
  FitbitWriters,
} from "@/lib/health/fitbit-auto-log";
import type * as FitbitAutoLogModule from "@/lib/health/fitbit-auto-log";

import { fakeApi, reply } from "@test/fake-api";
import { habit, habitsBody } from "@test/fixtures";
import { renderWithQuery } from "@test/query";

// Stands in for the Android link; the last test swaps in the off-Android stub's null.
jest.mock("@/lib/health/fitbit-auto-log", () => ({
  fitbitAutoLog: { links: jest.fn(), link: jest.fn(), setThreshold: jest.fn(), unlink: jest.fn() },
}));

interface WritersState {
  current: FitbitWriters | null;
}

const mockWriters: WritersState = { current: null };

jest.mock("@/lib/health/fitbit-writers", () => ({
  useFitbitWriters: () => mockWriters.current,
}));

const mocked = jest.requireMock<{ fitbitAutoLog: FitbitAutoLog | null }>(
  "@/lib/health/fitbit-auto-log",
);

const autoLog = jest.requireMock<{ fitbitAutoLog: jest.Mocked<FitbitAutoLog> }>(
  "@/lib/health/fitbit-auto-log",
).fitbitAutoLog;

const WRITERS: FitbitWriters = {
  counts: {},
  recordStyles: {},
  check: jest.fn(),
  importDurations: jest.fn(),
};

const LINKED: LinkResult = { status: "linked", added: 2 };

function linkedTo(links: FitbitLinks, result = LINKED) {
  const state = { links };

  autoLog.links.mockImplementation(() => Promise.resolve(state.links));
  autoLog.link.mockImplementation((rule: FitbitRule, link: FitbitLink) => {
    state.links = { ...state.links, [rule]: link };

    return Promise.resolve(result);
  });
  autoLog.setThreshold.mockImplementation((rule: FitbitRule, threshold: number) => {
    const found = state.links[rule];

    if (found) state.links = { ...state.links, [rule]: { ...found, threshold } };

    return Promise.resolve();
  });
  autoLog.unlink.mockImplementation((rule: FitbitRule) => {
    state.links = { ...state.links, [rule]: undefined };

    return Promise.resolve();
  });
}

const show = (record: RecordStyle = "check") =>
  renderWithQuery(<FitbitImport habit="walk" record={record} />);

// The button stays disabled until the links load from storage.
async function press(name: string) {
  const button = await screen.findByRole("button", { name });

  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.press(button);
}

const WALK_STEPS: FitbitLinks = { steps: { habit: "walk", threshold: 8000 } };
const WALK_EXERCISE: FitbitLinks = { exercise: { habit: "walk", threshold: 20 } };

beforeEach(() => {
  fakeApi();
  jest.clearAllMocks();
  mockWriters.current = WRITERS;
});

describe("FitbitImport", () => {
  it("shows nothing on a Habit no Fitbit rule completes", async () => {
    linkedTo({ steps: { habit: "run", threshold: 12_000 } });
    await show();

    await waitFor(() => expect(autoLog.links).toHaveBeenCalled());
    expect(screen.queryByText("Fitbit")).not.toBeOnTheScreen();
    expect(screen.queryByLabelText("Hours of sleep")).not.toBeOnTheScreen();
  });

  it("shows only the rule this Habit was made for", async () => {
    linkedTo({ ...WALK_STEPS, sleep: { habit: "rest", threshold: 7 } });
    await show();

    expect(
      await screen.findByText("Done on Days with 8000 Fitbit steps or more."),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText("Steps a day")).toHaveDisplayValue("8000");
    expect(screen.queryByLabelText("Hours of sleep")).not.toBeOnTheScreen();
    expect(screen.queryByLabelText("Exercise minutes a day")).not.toBeOnTheScreen();
  });

  it.each([
    ["sleep", 7, "Hours of sleep", "Done on Days after 7 hours of Fitbit sleep or more."],
    [
      "exercise",
      20,
      "Exercise minutes a day",
      "Done on Days with 20 Fitbit exercise minutes or more.",
    ],
  ] as const)(
    "shows the %s threshold a check Habit needs",
    async (rule, threshold, field, line) => {
      linkedTo({ [rule]: { habit: "walk", threshold } });
      await show();

      expect(await screen.findByText(line)).toBeOnTheScreen();
      expect(screen.getByLabelText(field)).toHaveDisplayValue(String(threshold));
    },
  );

  it("saves a new threshold on a linked rule when the owner leaves the field", async () => {
    linkedTo(WALK_STEPS);
    await show();
    await screen.findByText("Done on Days with 8000 Fitbit steps or more.");
    const field = screen.getByLabelText("Steps a day");

    await fireEvent(field, "blur");
    await userEvent.paste(field, "abc");
    await fireEvent(field, "blur");

    expect(autoLog.setThreshold).not.toHaveBeenCalled();

    await userEvent.paste(field, "10000");
    await fireEvent(field, "blur");

    expect(autoLog.setThreshold).toHaveBeenCalledWith("steps", 10_000);
    expect(
      await screen.findByText("Done on Days with 10000 Fitbit steps or more."),
    ).toBeOnTheScreen();
  });

  it("logs exercise sessions on a linked Duration Habit, with no threshold", async () => {
    linkedTo(WALK_EXERCISE);
    await show("duration");

    expect(
      await screen.findByText("Fitbit exercise sessions are logged here when the app opens."),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText("Exercise minutes a day")).not.toBeOnTheScreen();

    await press("Stop logging Fitbit exercise");

    expect(autoLog.unlink).toHaveBeenCalledWith("exercise");
  });

  it("stops using Fitbit on a linked rule, which hides the section", async () => {
    linkedTo(WALK_STEPS);
    await show();

    await press("Stop using Fitbit steps");

    expect(autoLog.unlink).toHaveBeenCalledWith("steps");
    await waitFor(() => expect(screen.queryByText("Fitbit")).not.toBeOnTheScreen());
  });

  it("says so when reading Health Connect fails", async () => {
    linkedTo(WALK_STEPS);
    autoLog.unlink.mockRejectedValue(new Error("SecurityException"));
    await show();

    await press("Stop using Fitbit steps");

    expect(await screen.findByText("Couldn't read Fitbit data. Try again.")).toBeOnTheScreen();
  });

  it.each([
    ["duration", "steps", "This Habit's Record style no longer takes Fitbit steps."],
    ["count", "sleep", "This Habit's Record style no longer takes Fitbit sleep."],
  ] as const)(
    "lets the owner unlink a rule the %s Habit's Record style no longer takes",
    async (record, rule, paused) => {
      linkedTo({ [rule]: { habit: "walk", threshold: 8000 } });
      await show(record);

      expect(await screen.findByText(paused)).toBeOnTheScreen();

      await press(rule === "steps" ? "Stop using Fitbit steps" : "Stop using Fitbit sleep");

      expect(autoLog.unlink).toHaveBeenCalledWith(rule);
      await waitFor(() => expect(screen.queryByText(paused)).not.toBeOnTheScreen());
    },
  );

  it("shows nothing off Android, where Health Connect is missing", async () => {
    const stub = jest.requireActual<typeof FitbitAutoLogModule>("@/lib/health/fitbit-auto-log");

    mocked.fitbitAutoLog = stub.fitbitAutoLog;
    await show();
    mocked.fitbitAutoLog = autoLog;

    expect(stub.useFitbitAutoLog).not.toThrow();
    expect(screen.queryByRole("button")).not.toBeOnTheScreen();
  });
});

const TRACKER = { "/api/habits?view=tracker": reply(habitsBody([habit()])) };

const showHabits = () => renderWithQuery(<FitbitHabits />);

describe("FitbitHabits", () => {
  it("adds a Sleep Habit and links it at the default threshold", async () => {
    linkedTo(WALK_STEPS, { status: "linked", added: 1 });
    const { writes } = fakeApi({ ...TRACKER, "POST /api/habits": reply({ id: "rest" }) });

    await showHabits();

    expect(await screen.findByRole("button", { name: "New Exercise Habit" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "New Steps Habit" })).not.toBeOnTheScreen();

    await press("New Sleep Habit");

    expect(await screen.findByText("Marked 1 Day done from Fitbit.")).toBeOnTheScreen();
    expect(writes[0]?.body).toMatchObject({
      type: "habit",
      name: "Sleep",
      record: "check",
      autoLogged: true,
    });
    expect(autoLog.link).toHaveBeenCalledWith(
      "sleep",
      { habit: "rest", threshold: 7 },
      { ...WRITERS, recordStyles: { rest: "check" } },
    );
  });

  it("offers a rule again once its Habit is deleted", async () => {
    linkedTo({ steps: { habit: "gone", threshold: 8000 } });
    fakeApi({ ...TRACKER, "POST /api/habits": reply({ id: "steps" }) });

    await showHabits();
    await press("New Steps Habit");

    expect(await screen.findByText("Marked 2 Days done from Fitbit.")).toBeOnTheScreen();
  });

  it("deletes the new Habit when Health Connect refuses the link", async () => {
    linkedTo({}, { status: "denied" });
    const { writes } = fakeApi({ ...TRACKER, "POST /api/habits": reply({ id: "rest" }) });

    await showHabits();
    await press("New Sleep Habit");

    expect(
      await screen.findByText("Allow Journal to read Sleep in Health Connect, then try again."),
    ).toBeOnTheScreen();
    expect(writes.at(-1)?.body).toEqual({ type: "delete-habit", id: "rest" });
  });

  it("says Health Connect is missing", async () => {
    linkedTo({}, { status: "unavailable" });
    fakeApi({ ...TRACKER, "POST /api/habits": reply({ id: "rest" }) });

    await showHabits();
    await press("New Steps Habit");

    expect(
      await screen.findByText(
        "Health Connect isn’t on this phone. Install or update it, then try again.",
      ),
    ).toBeOnTheScreen();
  });

  it("says so when the Habit can't be saved, and links nothing", async () => {
    linkedTo({});
    fakeApi({ ...TRACKER, "POST /api/habits": reply(new Error("offline")) });

    await showHabits();
    await press("New Steps Habit");

    expect(await screen.findByText("Couldn't add the Habit. Try again.")).toBeOnTheScreen();
    expect(autoLog.link).not.toHaveBeenCalled();
  });

  it("can't add until every Habit's history loads", async () => {
    linkedTo({});
    mockWriters.current = null;
    fakeApi(TRACKER);

    await showHabits();

    expect(await screen.findByRole("button", { name: "New Steps Habit" })).toBeDisabled();
  });

  it("shows nothing once every rule has its Habit", async () => {
    linkedTo({
      steps: { habit: "walk", threshold: 8000 },
      sleep: { habit: "walk", threshold: 7 },
      exercise: { habit: "walk", threshold: 20 },
    });
    fakeApi(TRACKER);

    const { client } = await showHabits();

    await waitFor(() => expect(client.isFetching()).toBe(0));
    // TanStack batches its render on a timer, which Jest fakes.
    await act(() => jest.runOnlyPendingTimersAsync());
    expect(screen.queryByText("Fitbit")).not.toBeOnTheScreen();
  });

  it("shows nothing off Android", async () => {
    const stub = jest.requireActual<typeof FitbitAutoLogModule>("@/lib/health/fitbit-auto-log");

    mocked.fitbitAutoLog = stub.fitbitAutoLog;
    await showHabits();
    mocked.fitbitAutoLog = autoLog;

    expect(screen.queryByRole("button")).not.toBeOnTheScreen();
  });
});
