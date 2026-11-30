/** A valid v4 UUID that reads as `n`, so tests can name client ids by number. */
export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
