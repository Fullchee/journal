import { formatDay, shiftDay, torontoDay } from "@/core";
import { Button, Icon, Text } from "@/ui";
import { router, useLocalSearchParams } from "expo-router";
import ChevronLeft from "lucide-react-native/icons/chevron-left";
import ChevronRight from "lucide-react-native/icons/chevron-right";
import { useState } from "react";
import { View } from "react-native";

import { FocusDayTimeline } from "@/components/focus-day-timeline";
import { Screen } from "@/components/screen";

const DAY = /^\d{4}-\d{2}-\d{2}$/u;

// A Day after today has nothing recorded yet, so `?day=` stops at today.
const shownDay = (asked: string | undefined, today: string) =>
  asked !== undefined && DAY.test(asked) && asked <= today ? asked : today;

/** The Day timeline, `/focus/day?day=YYYY-MM-DD`: today when the Day is missing, malformed or still to come. */
export default function FocusDay() {
  const [today] = useState(() => torontoDay(new Date()));
  const { day: asked } = useLocalSearchParams<{ day?: string }>();
  const day = shownDay(asked, today);

  return (
    <Screen>
      <View className="flex-row items-center justify-between">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Previous day"
          onPress={() => router.setParams({ day: shiftDay(day, -1) })}
        >
          <Icon as={ChevronLeft} />
        </Button>
        <Text aria-level={2} variant="headline">
          {day === today
            ? "Today"
            : formatDay(day, { weekday: "short", month: "short", day: "numeric" })}
        </Text>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Next day"
          disabled={day >= today}
          onPress={() => router.setParams({ day: shiftDay(day, 1) })}
        >
          <Icon as={ChevronRight} />
        </Button>
      </View>
      <FocusDayTimeline day={day} />
    </Screen>
  );
}
