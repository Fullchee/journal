import { View } from "react-native";

import { cn } from "@/ui/lib/utils";

/** The engraved double hairline that opens a section; React Native has no `double` border style. */
export function DoubleRule({ className }: { className?: string }) {
  return <View aria-hidden className={cn("border-input h-0.75 border-y", className)} />;
}
