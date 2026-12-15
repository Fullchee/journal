import { Tabs } from "expo-router/js-tabs";
import type { LucideIcon } from "lucide-react-native";
import { Text, View, type ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";

import { PAGE, PAGES } from "@/components/pages";
import { SidebarButton, SidebarLayout } from "@/components/sidebar";
import { StreakMilestones } from "@/components/streak-milestones";
import { TAB_BAR_HEIGHT, TAB_LABEL_MAX_SCALE } from "@/components/tab-bar";
import { useIsWide } from "@/hooks/use-is-wide";
import type { FontFace } from "@/lib/fonts";

const tabIcon = (Icon: LucideIcon) =>
  function TabIcon({ color, size }: { color: ColorValue; size: number }) {
    return <Icon color={color} size={size} />;
  };

// The default 49dp bar fits only a 10px label under the icon, so the bar grows to fit a legible one.
// From 768px the sidebar lists every page, so the tab bar hides.
const tabBarStyle = (isWide: boolean, bottomInset: number) =>
  isWide ? ({ display: "none" } as const) : { height: TAB_BAR_HEIGHT + bottomInset };

// Small caps label the controls, at 13px rather than the tab bar's 10px default so they stay legible.
const tabLabel = {
  fontFamily: "AlegreyaSansSC_500Medium",
  fontSize: 13,
  lineHeight: 16,
} as const satisfies {
  fontFamily: FontFace;
  fontSize: number;
  lineHeight: number;
};

interface TabLabelProps {
  color: ColorValue;
  children: string;
}

function TabLabel({ color, children }: TabLabelProps) {
  return (
    <Text
      maxFontSizeMultiplier={TAB_LABEL_MAX_SCALE}
      numberOfLines={1}
      // oxlint-disable-next-line shadcn/no-inline-styles -- React Navigation passes the tab's tint color
      style={[tabLabel, { color }]}
    >
      {children}
    </Text>
  );
}

const IN_SIDEBAR = { tabBarItemStyle: { display: "none" } } as const;

/** A tab for each tab Page; the sidebar holds every Page. */
export default function TabsLayout() {
  const isWide = useIsWide();
  const { bottom } = useSafeAreaInsets();
  // Leaf green marks the open tab; graphite, not faded ink, keeps the others readable.
  const active = String(useCSSVariable("--color-primary"));
  const inactive = String(useCSSVariable("--color-muted-foreground"));

  return (
    // Past 1024px the app keeps a page width, so the sidebar, headers and panes share one set of edges.
    <View className="bg-muted flex-1 lg:items-center">
      <View className="lg:border-border w-full max-w-5xl flex-1 lg:border-x">
        <SidebarLayout>
          <Tabs
            // Back returns to the tab you came from, such as Today after its Plan the day button.
            backBehavior="history"
            screenOptions={{
              tabBarPosition: "bottom",
              tabBarLabelPosition: "below-icon",
              tabBarStyle: tabBarStyle(isWide, bottom),
              tabBarLabel: TabLabel,
              tabBarActiveTintColor: active,
              tabBarInactiveTintColor: inactive,
              headerLeft: SidebarButton,
            }}
          >
            {PAGES.flatMap(({ tab, label, icon }) =>
              tab === undefined
                ? []
                : [
                    <Tabs.Screen
                      key={tab}
                      name={tab}
                      options={{ title: label, tabBarIcon: tabIcon(icon) }}
                    />,
                  ],
            )}
            {/* The sidebar reaches the rest. SDK 58's `href: null` redirects away from a tab, so only its button hides. */}
            <Tabs.Screen name="habits" options={{ title: PAGE.habits.label, ...IN_SIDEBAR }} />
            <Tabs.Screen name="check-ins" options={{ title: PAGE.checkIns.label, ...IN_SIDEBAR }} />
            <Tabs.Screen name="connections" options={{ headerShown: false, ...IN_SIDEBAR }} />
            <Tabs.Screen name="(notes)" options={{ headerShown: false, ...IN_SIDEBAR }} />
          </Tabs>
        </SidebarLayout>
        <StreakMilestones />
      </View>
    </View>
  );
}
