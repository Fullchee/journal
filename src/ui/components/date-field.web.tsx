import type { DateFieldProps } from "./date-field";

/** The browser's own date picker; its value is already YYYY-MM-DD. */
export function DateField({ label, value, min, max, onChange }: DateFieldProps) {
  return (
    <input
      type="date"
      aria-label={label}
      value={value}
      min={min}
      max={max}
      onChange={(event) => onChange(event.target.value)}
      className="border-input bg-background text-foreground min-h-12 rounded-button border px-3 scheme-light dark:scheme-dark"
    />
  );
}
