import {
  blankHabit,
  FITBIT_DEFAULT_THRESHOLDS,
  FITBIT_RULES,
  FITBIT_RULES_BY_RECORD,
  fitbitThreshold,
  type FitbitRule,
  type RecordStyle,
} from "@/core";
import { Button, Icon, Text } from "@/ui";
import { useQuery } from "@tanstack/react-query";
import Activity from "lucide-react-native/icons/activity";
import { useState } from "react";
import { View, type TextInputProps } from "react-native";

import { TextField } from "@/components/habits/form-fields";
import { useLinkChange } from "@/hooks/use-link-change";
import { useIsOnline } from "@/lib/data/data-provider";
import { useDeleteHabit, useHabitTracker, useSaveHabit } from "@/lib/data/habits";
import type { LinkResult } from "@/lib/health/health-connect-auto-log";
import {
  fitbitAutoLog,
  type FitbitAutoLog,
  type FitbitLink,
  type FitbitWriters,
} from "@/lib/health/fitbit-auto-log";
import { useFitbitWriters } from "@/lib/health/fitbit-writers";

const LINKS_KEY = ["fitbit-auto-log"] as const;
const FITBIT_UNREADABLE = "Couldn't read Fitbit data. Try again.";

interface RuleCopy {
  /** The Health Connect data the owner allows reading. */
  data: string;
  field: string;
  stop: string;
  linked: (threshold: number) => string;
}

const CHECK_COPY: Record<FitbitRule, RuleCopy> = {
  steps: {
    data: "Steps",
    field: "Steps a day",
    stop: "Stop using Fitbit steps",
    linked: (n) => `Done on Days with ${String(n)} Fitbit steps or more.`,
  },
  sleep: {
    data: "Sleep",
    field: "Hours of sleep",
    stop: "Stop using Fitbit sleep",
    linked: (n) => `Done on Days after ${String(n)} hours of Fitbit sleep or more.`,
  },
  exercise: {
    data: "Exercise",
    field: "Exercise minutes a day",
    stop: "Stop using Fitbit exercise",
    linked: (n) => `Done on Days with ${String(n)} Fitbit exercise minutes or more.`,
  },
};

const MINUTES_COPY: RuleCopy = {
  ...CHECK_COPY.exercise,
  stop: "Stop logging Fitbit exercise",
  linked: () => "Fitbit exercise sessions are logged here when the app opens.",
};

/** A Record style that takes at least one rule. */
type LinkStyle = Exclude<RecordStyle, "count">;

const plural = (n: number, one: string) => (n === 1 ? `1 ${one}` : `${String(n)} ${one}s`);

function linkedMessage(result: LinkResult, copy: RuleCopy) {
  if (result.status === "linked") return `Marked ${plural(result.added, "Day")} done from Fitbit.`;

  return result.status === "unavailable"
    ? "Health Connect isn’t on this phone. Install or update it, then try again."
    : `Allow Journal to read ${copy.data} in Health Connect, then try again.`;
}

interface RuleProps {
  rule: FitbitRule;
  copy: RuleCopy;
  autoLog: FitbitAutoLog;
  change: (action: () => Promise<string>) => Promise<void>;
  disabled: boolean;
}

// A Duration Habit takes every exercise minute, so only a check Habit has a threshold.
function ThresholdField({
  record,
  copy,
  ...props
}: Pick<TextInputProps, "value" | "onChangeText" | "onBlur"> & {
  record: LinkStyle;
  copy: RuleCopy;
}) {
  return (
    record === "check" && <TextField label={copy.field} keyboardType="decimal-pad" {...props} />
  );
}

/** A rule this Habit uses: a new threshold saves once the owner leaves the field. */
function StopButton({
  rule,
  copy,
  autoLog,
  change,
  disabled,
}: Pick<RuleProps, "rule" | "copy" | "autoLog" | "change" | "disabled">) {
  const unlink = () =>
    change(async () => {
      await autoLog.unlink(rule);

      return "Fitbit no longer completes this Habit.";
    });

  return (
    <Button variant="outline" disabled={disabled} onPress={() => void unlink()}>
      <Icon as={Activity} />
      <Text>{copy.stop}</Text>
    </Button>
  );
}

function LinkedRule({
  rule,
  link,
  record,
  copy,
  autoLog,
  change,
  reload,
  disabled,
}: RuleProps & { link: FitbitLink; record: LinkStyle; reload: () => Promise<void> }) {
  const [text, setText] = useState(String(link.threshold));

  async function saveThreshold() {
    const threshold = fitbitThreshold(text);

    if (threshold === null || threshold === link.threshold) return;
    await autoLog.setThreshold(rule, threshold);
    await reload();
  }

  return (
    <>
      <ThresholdField
        record={record}
        copy={copy}
        value={text}
        onChangeText={setText}
        onBlur={() => void saveThreshold()}
      />
      <Text>{copy.linked(link.threshold)}</Text>
      <StopButton rule={rule} copy={copy} autoLog={autoLog} change={change} disabled={disabled} />
    </>
  );
}

function RuleLink({
  rule,
  link,
  record,
  autoLog,
}: {
  rule: FitbitRule;
  link: FitbitLink;
  record: LinkStyle;
  autoLog: FitbitAutoLog;
}) {
  const isOnline = useIsOnline();
  const { message, busy, change, reload } = useLinkChange(LINKS_KEY, FITBIT_UNREADABLE);
  const copy = record === "check" ? CHECK_COPY[rule] : MINUTES_COPY;

  return (
    <View className="gap-2">
      <LinkedRule
        rule={rule}
        link={link}
        record={record}
        copy={copy}
        autoLog={autoLog}
        change={change}
        reload={reload}
        disabled={!isOnline || busy}
      />
      {message !== "" && <Text variant="muted">{message}</Text>}
    </View>
  );
}

/** A rule linked before the Habit's Record style changed: it no longer completes the Habit, but can still be unlinked. */
function UnfitRule({ rule, autoLog }: { rule: FitbitRule; autoLog: FitbitAutoLog }) {
  const isOnline = useIsOnline();
  const { message, busy, change } = useLinkChange(LINKS_KEY, FITBIT_UNREADABLE);
  const copy = CHECK_COPY[rule];

  return (
    <View className="gap-2">
      <Text>{`This Habit's Record style no longer takes Fitbit ${copy.data.toLowerCase()}.`}</Text>
      <StopButton
        rule={rule}
        copy={copy}
        autoLog={autoLog}
        change={change}
        disabled={!isOnline || busy}
      />
      {message !== "" && <Text variant="muted">{message}</Text>}
    </View>
  );
}

function FitbitSection({
  habit,
  record,
  autoLog,
}: {
  habit: string;
  record: RecordStyle;
  autoLog: FitbitAutoLog;
}) {
  const { data: links } = useQuery({ queryKey: LINKS_KEY, queryFn: autoLog.links });

  const mine = FITBIT_RULES.flatMap((rule) => {
    const link = links?.[rule];

    return link?.habit === habit ? { rule, link } : [];
  });

  if (mine.length === 0) return null;

  return (
    <View className="gap-4 border-t border-border pt-4">
      <View className="gap-1">
        <Text aria-level={3} variant="title">
          Fitbit
        </Text>
        <Text variant="muted">Reads Fitbit data in Health Connect when the app opens.</Text>
      </View>
      {mine.map(({ rule, link }) =>
        record !== "count" && FITBIT_RULES_BY_RECORD[record].includes(rule) ? (
          <RuleLink key={rule} rule={rule} link={link} record={record} autoLog={autoLog} />
        ) : (
          <UnfitRule key={rule} rule={rule} autoLog={autoLog} />
        ),
      )}
    </View>
  );
}

/** The Fitbit rule this Habit was made for, on this phone. Fitbit Habits are made from the Habits tab. */
export function FitbitImport({ habit, record }: { habit: string; record: RecordStyle }) {
  if (fitbitAutoLog === null) return null;

  return <FitbitSection habit={habit} record={record} autoLog={fitbitAutoLog} />;
}

const FITBIT_HABIT_NAMES: Record<FitbitRule, string> = {
  steps: "Steps",
  sleep: "Sleep",
  exercise: "Exercise",
};

/** Makes the rule's own Habit, then links it; a Habit Fitbit can't complete is deleted again. */
function AddFitbitHabit({ rule, autoLog }: { rule: FitbitRule; autoLog: FitbitAutoLog }) {
  const isOnline = useIsOnline();
  const writers = useFitbitWriters();
  const save = useSaveHabit();
  const remove = useDeleteHabit();
  const { message, busy, change } = useLinkChange(LINKS_KEY, FITBIT_UNREADABLE);
  const name = FITBIT_HABIT_NAMES[rule];

  const add = (ready: FitbitWriters) =>
    change(async () => {
      const habit = await save
        .mutateAsync({ ...blankHabit("good"), name, record: "check", autoLogged: true })
        .catch(() => null);

      if (habit === null) return "Couldn't add the Habit. Try again.";

      // The tracker refetches after the save, so the new Habit's Record style isn't in the writers yet.
      const result = await autoLog.link(
        rule,
        { habit, threshold: FITBIT_DEFAULT_THRESHOLDS[rule] },
        { ...ready, recordStyles: { ...ready.recordStyles, [habit]: "check" } },
      );

      if (result.status !== "linked") await remove.mutateAsync(habit);

      return linkedMessage(result, CHECK_COPY[rule]);
    });

  return (
    <View className="gap-2">
      <Button
        variant="outline"
        disabled={!isOnline || busy || writers === null}
        onPress={writers === null ? undefined : () => void add(writers)}
      >
        <Icon as={Activity} />
        <Text>{`New ${name} Habit`}</Text>
      </Button>
      {message !== "" && <Text variant="muted">{message}</Text>}
    </View>
  );
}

function FitbitHabitList({ autoLog }: { autoLog: FitbitAutoLog }) {
  const { data: links } = useQuery({ queryKey: LINKS_KEY, queryFn: autoLog.links });
  const { data } = useHabitTracker();

  if (links === undefined || data === undefined) return null;

  const habits = new Set(data.habits.map(({ id }) => id));
  const free = FITBIT_RULES.filter((rule) => !habits.has(links[rule]?.habit ?? ""));

  if (free.length === 0) return null;

  return (
    <View className="gap-3">
      <View className="gap-1">
        <Text aria-level={2} variant="title">
          Fitbit
        </Text>
        <Text variant="muted">Each adds a Habit that Fitbit completes on this phone.</Text>
      </View>
      {free.map((rule) => (
        <AddFitbitHabit key={rule} rule={rule} autoLog={autoLog} />
      ))}
    </View>
  );
}

/** One Habit per Fitbit rule: steps, sleep and exercise each get their own, never a link on another Habit. */
export function FitbitHabits() {
  if (fitbitAutoLog === null) return null;

  return <FitbitHabitList autoLog={fitbitAutoLog} />;
}
