/** A whole number as it reads: `12,345`. The same everywhere, whatever the system's language. */
export function count(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+$)/g, ",");
}
