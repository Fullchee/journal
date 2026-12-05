import { LEVELS, ZONES, type Zone } from "@/core";
import * as React from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Pattern, Rect } from "react-native-svg";
import { useCSSVariable } from "uniwind";

import { Text } from "./text";
import { cn } from "@/ui/lib/utils";

// Plates run Storm to Sun, left to right; within a plate the upper half sits on top.
const PLATES = ZONES.map((zone) => ({ zone, halves: LEVELS.filter((l) => l.zone === zone) }));

// Plates go in pairs, so a wrapped row is two by two, never three and one.
const PLATE_PAIRS = [PLATES.slice(0, 2), PLATES.slice(2)];

// From 150% text, four plates side by side leave each half too narrow for its label, so they stack two by two.
const GRID_FONT_SCALE = 1.5;

// Web text size scales rem, not fontScale, so there a pair wraps once two plates of 4rem (a half label's width) no longer fit.
function pairClass(isGrid: boolean) {
  if (Platform.OS === "web") return "grow basis-[8.75rem]";

  return isGrid ? "basis-full" : "flex-1";
}

const CLOUD = "M15 34h30a8 8 0 0 0 0-16 11 11 0 0 0-21-3 9 9 0 0 0-9 19z";

const SUN_RAYS = Array.from({ length: 12 }, (_, i) => {
  const a = (i * Math.PI) / 6;
  const end = i % 2 === 0 ? 21 : 17;

  return {
    x1: 30 + Math.cos(a) * 13,
    y1: 24 + Math.sin(a) * 13,
    x2: 30 + Math.cos(a) * end,
    y2: 24 + Math.sin(a) * end,
  };
});

// Line engravings of the four zones, ported from the web app; hatching stands in for the plate's tone.
function ZoneEngraving({ zone, color }: { zone: Zone; color: string }) {
  const id = React.useId();
  const hatch = `hatch${id}`;
  const cross = `cross${id}`;
  const clip = `clip${id}`;

  return (
    <Svg
      viewBox="0 0 60 48"
      width={80}
      height={64}
      fill="none"
      stroke={color}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      testID={`${zone} engraving`}
    >
      <Defs>
        <Pattern
          id={hatch}
          width={3}
          height={3}
          patternUnits="userSpaceOnUse"
          patternTransform={`rotate(${zone === "Sun" ? 0 : 45})`}
        >
          <Line x1={0} y1={0} x2={0} y2={3} stroke={color} strokeWidth={0.7} />
        </Pattern>
        <Pattern
          id={cross}
          width={3}
          height={3}
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-45)"
        >
          <Line x1={0} y1={0} x2={0} y2={3} stroke={color} strokeWidth={0.7} />
        </Pattern>
        <ClipPath id={clip}>
          {zone === "Sun" ? <Rect x={0} y={25} width={60} height={23} /> : <Path d={CLOUD} />}
        </ClipPath>
      </Defs>
      {zone === "Sun" ? (
        <>
          <Circle cx={30} cy={24} r={9} fill={`url(#${hatch})`} strokeWidth={1.2} />
          <Circle
            cx={30}
            cy={24}
            r={9}
            fill={`url(#${cross})`}
            stroke="none"
            clipPath={`url(#${clip})`}
          />
          {SUN_RAYS.map((ray) => (
            <Line key={`${ray.x2},${ray.y2}`} {...ray} strokeWidth={1.1} />
          ))}
        </>
      ) : (
        <>
          {/* Tone deepens from Cloud to Storm: Cloud hatches its lower body, Rain adds a cross-hatched base, Storm cross-hatches it all. */}
          <G clipPath={`url(#${clip})`}>
            <Rect x={0} y={22} width={60} height={14} fill={`url(#${hatch})`} stroke="none" />
            {zone !== "Cloud" && (
              <Rect x={0} y={29} width={60} height={7} fill={`url(#${cross})`} stroke="none" />
            )}
            {zone === "Storm" && (
              <Rect x={0} y={0} width={60} height={36} fill={`url(#${cross})`} stroke="none" />
            )}
          </G>
          <Path d={CLOUD} strokeWidth={1.2} />
          {zone === "Rain" &&
            [18, 25, 32, 39].map((x) => (
              <Line key={x} x1={x} y1={38} x2={x - 3} y2={45} strokeWidth={1.1} />
            ))}
          {zone === "Storm" && <Path d="M31 35l-5 7h5l-3 6" strokeWidth={1.4} />}
        </>
      )}
    </Svg>
  );
}

export interface ZonePlatesProps {
  /** The open Check-in's score, lit until the details close. */
  picked: number | undefined;
  /** The zone the Android widget asked for. */
  marked: Zone | undefined;
  onPick: (score: number) => void;
}

export function ZonePlates({ picked, marked, onPick }: ZonePlatesProps) {
  // react-native-svg needs real colour strings, not `var(...)`, so tokens are read in JS.
  const [ink, onPrimary] = useCSSVariable(["--color-foreground", "--color-primary-foreground"]);
  const isGrid = useWindowDimensions().fontScale >= GRID_FONT_SCALE;

  return (
    <View testID="zone-plates" className="flex-row flex-wrap gap-2.5">
      {PLATE_PAIRS.map((pair) => (
        <View
          key={pair.map((plate) => plate.zone).join("-")}
          className={cn("flex-row gap-2.5", pairClass(isGrid))}
        >
          {pair.map((plate) => (
            <View key={plate.zone} className="flex-1 items-center gap-2">
              {/* The offset frame: a hairline 3px outside the plate's own engraved edge. */}
              <View className="border-border w-full rounded-t-full border p-0.5">
                <View
                  className={cn(
                    "border-input w-full overflow-hidden rounded-t-full border",
                    marked === plate.zone && "border-primary border-2",
                  )}
                >
                  {plate.halves.map((l) => {
                    const on = picked === l.score;

                    return (
                      <Pressable
                        key={l.score}
                        role="button"
                        aria-label={`${l.zone}, ${l.half} half`}
                        aria-pressed={on}
                        onPress={() => onPick(l.score)}
                        className={cn(
                          "items-center justify-end gap-0.5 px-1 py-2",
                          l.half === "upper" ? "min-h-28 pt-4" : "border-border min-h-12 border-t",
                          on ? "bg-primary" : "bg-card active:bg-accent",
                        )}
                      >
                        {l.half === "upper" && (
                          <ZoneEngraving zone={l.zone} color={String(on ? onPrimary : ink)} />
                        )}
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          maxFontSizeMultiplier={GRID_FONT_SCALE}
                          className={cn(
                            "font-label text-zone",
                            on ? "text-primary-foreground" : "text-muted-foreground",
                          )}
                        >
                          {l.half}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <Text className="font-label-bold">{plate.zone}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
