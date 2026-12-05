import { InnerHairline, Text, cn } from "@/ui";
import { Platform, Pressable, TextInput, View, type TextInputProps } from "react-native";

export interface Choice<T> {
  id: T;
  label: string;
}

interface ChoiceChipsProps<T> {
  label: string;
  options: readonly Choice<T>[];
  isSelected: (id: T) => boolean;
  onPick: (id: T) => void;
  /** Lets the owner pick several options instead of one. */
  multiple?: boolean;
}

export function ChoiceChips<T extends string | number>({
  label,
  options,
  isSelected,
  onPick,
  multiple = false,
}: ChoiceChipsProps<T>) {
  const chips = options.map((option) => {
    const selected = isSelected(option.id);

    return (
      <Pressable
        key={option.id}
        role={multiple ? "checkbox" : "radio"}
        aria-checked={selected}
        className={cn(
          "min-h-12 justify-center rounded-button border px-3.5",
          selected ? "border-primary bg-primary" : "border-input bg-card active:bg-accent",
        )}
        onPress={() => onPick(option.id)}
      >
        <InnerHairline tone={selected ? "filled" : "outline"} />
        <Text className={cn(selected && "text-primary-foreground")}>{option.label}</Text>
      </Pressable>
    );
  });

  return (
    <View className="gap-1" role={multiple ? "group" : "radiogroup"} aria-label={label}>
      <Text variant="muted">{label}</Text>
      <View className="flex-row flex-wrap gap-2">{chips}</View>
    </View>
  );
}

export function TextField({
  label,
  className,
  rows,
  ...props
}: TextInputProps & { label: string }) {
  return (
    <View className="gap-1">
      <Text variant="muted">{label}</Text>
      <TextInput
        aria-label={label}
        className={cn(
          "min-h-12 rounded-button border border-input bg-background px-3 py-2 font-sans text-base text-foreground",
          className,
        )}
        placeholderTextColorClassName="accent-muted-foreground"
        // A web textarea starts `rows` tall; Android would fix the height to it instead.
        rows={Platform.OS === "web" ? rows : undefined}
        {...props}
      />
    </View>
  );
}
