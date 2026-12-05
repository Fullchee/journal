import type { TimeFieldProps } from "./time-field";

/** The browser's own time picker; its value is already HH:MM. */
export function TimeField({ label, value, onChange }: TimeFieldProps) {
  return (
    <input
      type="time"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded-button border-input bg-background text-foreground min-h-12 border px-3"
    />
  );
}
