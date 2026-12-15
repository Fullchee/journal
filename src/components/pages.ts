import type { Href } from "expo-router";
import BookOpen from "lucide-react-native/icons/book-open";
import CalendarCheck from "lucide-react-native/icons/calendar-check";
import CalendarRange from "lucide-react-native/icons/calendar-range";
import CircleAlert from "lucide-react-native/icons/circle-alert";
import CloudSun from "lucide-react-native/icons/cloud-sun";
import History from "lucide-react-native/icons/history";
import ListTodo from "lucide-react-native/icons/list-todo";
import Moon from "lucide-react-native/icons/moon";
import Sprout from "lucide-react-native/icons/sprout";
import Timer from "lucide-react-native/icons/timer";
import Users from "lucide-react-native/icons/users";
import type { LucideIcon } from "lucide-react-native";

interface Page {
  href: Href & string;
  label: string;
  icon: LucideIcon;
  /** The page's route in the `(tabs)` group, set only on the pages the phone tab bar shows. */
  tab?: string;
}

/** Every Page, in sidebar and tab bar order. */
export const PAGE = {
  checkIn: { href: "/", label: "Check-in", icon: CloudSun, tab: "index" },
  today: { href: "/today", label: "Today", icon: CalendarCheck, tab: "today" },
  plan: { href: "/plan", label: "Plan the day", icon: ListTodo, tab: "plan" },
  eveningReview: {
    href: "/evening-review",
    label: "Close the day",
    icon: Moon,
    tab: "evening-review",
  },
  habits: { href: "/habits", label: "Habits", icon: Sprout },
  problems: { href: "/habits?kind=bad", label: "Problems", icon: CircleAlert },
  checkIns: { href: "/check-ins", label: "Check-ins", icon: History },
  connections: { href: "/connections", label: "Connections", icon: Users },
  notes: { href: "/notes", label: "Notes", icon: BookOpen },
  weeklyRetro: { href: "/weekly-review", label: "Weekly retro", icon: CalendarRange },
  focus: { href: "/focus", label: "Focus", icon: Timer },
} as const satisfies Record<string, Page>;

export const PAGES: readonly Page[] = Object.values(PAGE);
