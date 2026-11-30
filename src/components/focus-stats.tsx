import {
  breaksLabel,
  clockLabel,
  formatDay,
  hoursLabel,
  onTimeLabel,
  plannedLabel,
  tamperLabel,
  tamperName,
  torontoDay,
  torontoTime,
  type FocusStatsBody,
  type FocusTally,
} from "@/core";
import { Text } from "@/ui";
import { View } from "react-native";

import { Section } from "@/components/screen";
import { useIsOnline } from "@/lib/data/data-provider";
import { useFocusStats } from "@/lib/data/focus";

const dayLabel = (day: string) =>
  formatDay(day, { weekday: "short", month: "short", day: "numeric" });

const atLabel = (at: string) => `${dayLabel(torontoDay(at))}, ${clockLabel(torontoTime(at))}`;

function Row({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <View className="border-border gap-0.5 border-b py-2">
      <View className="flex-row justify-between gap-3">
        <Text>{label}</Text>
        <Text>{value}</Text>
      </View>
      <Text variant="muted">{detail}</Text>
    </View>
  );
}

function Week({ tally }: { tally: FocusTally }) {
  return (
    <Section title="This week">
      <Text className="font-sans-bold">{hoursLabel(tally.focusMinutes)} focused</Text>
      <Text>{onTimeLabel(tally)}</Text>
      <Text>{plannedLabel(tally)}</Text>
      <Text>{breaksLabel(tally)}</Text>
      <Text>{tamperLabel(tally)}</Text>
    </Section>
  );
}

function Stats({ stats, today }: { stats: FocusStatsBody; today: string }) {
  const [thisWeek] = stats.weeks;

  return (
    <>
      {thisWeek !== undefined && <Week tally={thisWeek} />}
      <Section title="Days">
        <View>
          {stats.days.map((day) => (
            <Row
              key={day.day}
              label={day.day === today ? "Today" : dayLabel(day.day)}
              value={hoursLabel(day.focusMinutes)}
              detail={`${onTimeLabel(day)} · ${breaksLabel(day)}`}
            />
          ))}
        </View>
      </Section>
      <Section title="Weeks">
        <View>
          {stats.weeks.map((week) => (
            <Row
              key={week.from}
              label={`Week of ${formatDay(week.from, { month: "short", day: "numeric" })}`}
              value={hoursLabel(week.focusMinutes)}
              detail={`${onTimeLabel(week)} · ${tamperLabel(week)}`}
            />
          ))}
        </View>
      </Section>
      <Section title="Latest Sections">
        {stats.sections.length === 0 ? (
          <Text variant="muted">No Sections yet.</Text>
        ) : (
          <View>
            {stats.sections.map((section) => (
              <Row
                key={section.startedAt}
                label={section.label}
                value={section.outcome === "done" ? "Done" : "Ran out of time"}
                detail={`${atLabel(section.startedAt)} · planned ${hoursLabel(section.plannedMinutes)}, took ${hoursLabel(section.actualMinutes)}`}
              />
            ))}
          </View>
        )}
      </Section>
      <Section title="Tamper events">
        {stats.tamper.length === 0 ? (
          <Text variant="muted">None in the last 8 weeks.</Text>
        ) : (
          <View>
            {stats.tamper.map((event) => (
              <Row
                key={`${event.at}-${event.type}`}
                label={tamperName(event.type)}
                value={atLabel(event.at)}
                detail={event.detail}
              />
            ))}
          </View>
        )}
      </Section>
    </>
  );
}

/** The Pomodoro lock's stats up to `today`: focus time, on-time Sections, Breaks and tamper events. */
export function FocusStats({ today }: { today: string }) {
  const { data, isError } = useFocusStats(today);
  const online = useIsOnline();

  if (data === undefined)
    return (
      <Text variant="muted">
        {isError || !online ? "Focus stats need a connection." : "Reading focus stats…"}
      </Text>
    );

  return <Stats stats={data} today={today} />;
}
