import { dayTimeline, hourLabel, type DayTimeline, type PomodoroDayBody } from "@/core";
import { Text, cn } from "@/ui";
import { useEffect, useState } from "react";
import { View } from "react-native";
import Svg, { Defs, Line, Pattern, Rect } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { useIsOnline } from "@/lib/data/data-provider";
import { usePomodoroDay, usePomodoroNow } from "@/lib/data/focus";

// 96px an hour: a 25-minute Section has room for its start, label and task.
const PX_PER_MINUTE = 1.6;

// The now pill is about 18px tall; this centres it on the line.
const PILL_OFFSET = 9;

// The now line moves each minute.
const TICK_MS = 60_000;

/** The Day's minutes on screen, measured from the grid's first hour. */
function gridOf({ first }: DayTimeline) {
  const top = (minute: number) => (minute - first) * PX_PER_MINUTE;

  return {
    top,
    height: ({ start, end }: { start: number; end: number }) => (end - start) * PX_PER_MINUTE,
  };
}

type Marker = DayTimeline["markers"][number];

const markerLabel = ({ name, timeLabel, detail }: Marker) =>
  detail === "" ? `${name}, ${timeLabel}` : `${name}, ${timeLabel}: ${detail}`;

function useNow() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);

    return () => clearInterval(timer);
  }, []);

  return now;
}

function Stripes() {
  // react-native-svg needs a real colour string, not `var(...)`, so the token is read in JS.
  const [scarlet] = useCSSVariable(["--color-destructive"]);

  return (
    <View className="absolute inset-0" aria-hidden>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern
            id="running-stripes"
            width={8}
            height={8}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <Line x1={0} y1={0} x2={0} y2={8} stroke={String(scarlet)} strokeWidth={3} />
          </Pattern>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#running-stripes)" opacity={0.3} />
      </Svg>
    </View>
  );
}

function Sections({ timeline }: { timeline: DayTimeline }) {
  const { top, height } = gridOf(timeline);

  return timeline.sections.map((section) => {
    const done = section.outcome === "done";

    return (
      <View
        key={section.key}
        accessibilityLabel={`${section.label}, ${section.startLabel}, ${section.minutes}min, ${section.outcome}`}
        className={cn(
          "border-destructive absolute right-22 left-1 overflow-hidden rounded-sm border px-2 py-1",
          done ? "bg-destructive" : "bg-destructive/10 border-dashed",
        )}
        // oxlint-disable-next-line shadcn/no-inline-styles -- each block sits at its time of day
        style={{ top: top(section.start), height: height(section) }}
      >
        <Text className={cn("text-xs", done ? "text-background" : "text-destructive")}>
          {done ? section.startLabel : `${section.startLabel} · Missed`}
        </Text>
        <Text className={cn("font-sans-bold text-sm", done && "text-background")} numberOfLines={1}>
          {section.label}
        </Text>
        {section.task !== "" && (
          <Text
            className={cn("text-xs", done ? "text-background/80" : "text-muted-foreground")}
            numberOfLines={1}
          >
            {section.task}
          </Text>
        )}
        <Text
          className={cn(
            "absolute right-2 bottom-1 text-xs",
            done ? "text-background" : "text-destructive",
          )}
        >
          {section.minutes}min
        </Text>
      </View>
    );
  });
}

function Running({ timeline }: { timeline: DayTimeline }) {
  const { top, height } = gridOf(timeline);
  const { running } = timeline;

  if (running === null) return null;

  return (
    <View
      accessibilityLabel={`Running: ${running.label}, ${running.startLabel}, ${running.minutes}min`}
      className="border-destructive bg-background absolute right-22 left-1 overflow-hidden rounded-sm border px-2 py-1"
      // oxlint-disable-next-line shadcn/no-inline-styles -- the running Section sits at its time of day
      style={{ top: top(running.start), height: height(running) }}
    >
      <Stripes />
      <Text className="text-xs">{running.startLabel} · Running</Text>
      <Text className="font-sans-bold text-sm" numberOfLines={1}>
        {running.label}
      </Text>
      <Text className="absolute right-2 bottom-1 text-xs">{running.minutes}min</Text>
    </View>
  );
}

function Breaks({ timeline }: { timeline: DayTimeline }) {
  const { top, height } = gridOf(timeline);

  return timeline.breaks.map((rest) => (
    <View
      key={rest.key}
      accessibilityLabel={`Break, ${rest.minutes}min`}
      className="border-border bg-muted absolute right-22 left-1 overflow-hidden rounded-sm border px-2"
      // oxlint-disable-next-line shadcn/no-inline-styles -- each Break sits at its time of day
      style={{ top: top(rest.start), height: height(rest) }}
    >
      <Text variant="muted" className="text-xs" numberOfLines={1}>
        Break · {rest.minutes}min
      </Text>
    </View>
  ));
}

function Markers({ timeline }: { timeline: DayTimeline }) {
  const { top } = gridOf(timeline);

  return timeline.markers.map((marker) => (
    <View
      key={marker.key}
      accessibilityLabel={markerLabel(marker)}
      className="absolute right-0 w-21 flex-row items-center gap-1"
      // oxlint-disable-next-line shadcn/no-inline-styles -- each marker sits at its time of day
      style={{ top: top(marker.minute) - PILL_OFFSET }}
    >
      <View
        className={cn(
          "size-2 rounded-full",
          marker.tamper ? "bg-destructive" : "bg-muted-foreground",
        )}
      />
      <Text
        className={cn(
          "flex-1 text-xs",
          marker.tamper ? "text-destructive" : "text-muted-foreground",
        )}
        numberOfLines={1}
      >
        {marker.name}
      </Text>
    </View>
  ));
}

function NowLine({ timeline }: { timeline: DayTimeline }) {
  const { top } = gridOf(timeline);
  const { now } = timeline;

  if (now === null) return null;

  return (
    <View
      accessibilityLabel={`Now, ${now.label}`}
      className="absolute right-0 -left-20 flex-row items-center"
      // oxlint-disable-next-line shadcn/no-inline-styles -- the now line sits at the current time
      style={{ top: top(now.minute) - PILL_OFFSET }}
    >
      <View className="bg-destructive w-20 items-center rounded-sm px-1">
        <Text className="text-background text-xs">{now.label}</Text>
      </View>
      <View className="border-destructive flex-1 border-t-2" />
    </View>
  );
}

function Grid({ timeline }: { timeline: DayTimeline }) {
  const { top, height } = gridOf(timeline);

  return (
    <View
      accessibilityLabel="Day timeline"
      className="border-border relative ml-20 border-l"
      // oxlint-disable-next-line shadcn/no-inline-styles -- the grid's height scales with the Day's hours
      style={{ height: height({ start: timeline.first, end: timeline.last }) }}
    >
      {timeline.hours.map((hour) => (
        <View
          key={hour}
          className="border-border/50 absolute right-0 -left-20 border-t"
          // oxlint-disable-next-line shadcn/no-inline-styles -- each hour line sits at its time of day
          style={{ top: top(hour) }}
        >
          <Text variant="muted" className="w-18 text-xs tabular-nums">
            {hourLabel(hour)}
          </Text>
        </View>
      ))}
      <Breaks timeline={timeline} />
      <Sections timeline={timeline} />
      <Running timeline={timeline} />
      <Markers timeline={timeline} />
      <NowLine timeline={timeline} />
    </View>
  );
}

function StandupNote({ text }: { text: string }) {
  return (
    <View className="border-border bg-card gap-1 rounded-sm border p-4">
      <Text variant="title">Stand-up note</Text>
      <Text>{text}</Text>
    </View>
  );
}

function Timeline({ body }: { body: PomodoroDayBody }) {
  const { data: running } = usePomodoroNow();
  const timeline = dayTimeline(body, { running, now: useNow() });
  const empty = body.sections.length === 0 && body.events.length === 0 && timeline.running === null;

  return (
    <View className="gap-4">
      {timeline.standupNote !== null && <StandupNote text={timeline.standupNote} />}
      {empty && <Text variant="muted">No Sections on this Day.</Text>}
      <Grid timeline={timeline} />
    </View>
  );
}

/** One Day of the Pomodoro lock as a calendar day view: Sections, Breaks and events by the hour. */
export function FocusDayTimeline({ day }: { day: string }) {
  const { data, isError } = usePomodoroDay(day);
  const online = useIsOnline();

  if (data === undefined)
    return (
      <Text variant="muted">
        {isError || !online ? "The Day timeline needs a connection." : "Reading the Day…"}
      </Text>
    );

  return <Timeline body={data} />;
}
