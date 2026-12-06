const relativeFormatter =
  typeof Intl !== "undefined" && typeof Intl.RelativeTimeFormat === "function"
    ? new Intl.RelativeTimeFormat("es-SV", { numeric: "auto" })
    : null;

const fullDateFormatter =
  typeof Intl !== "undefined" && typeof Intl.DateTimeFormat === "function"
    ? new Intl.DateTimeFormat("es-SV", {
        dateStyle: "medium",
        timeStyle: "short",
      })
    : null;

export function formatRelativeTime(value?: string | Date | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  const ms = date.getTime();
  if (!Number.isFinite(ms)) return "—";

  const diffSec = Math.round((ms - Date.now()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return "hace un momento";

  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["week", 60 * 60 * 24 * 7],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
  ];

  for (const [unit, secondsInUnit] of units) {
    if (absSec >= secondsInUnit) {
      const delta = Math.round(diffSec / secondsInUnit);
      if (relativeFormatter) return relativeFormatter.format(delta, unit);
      return `${Math.abs(delta)} ${unit}`;
    }
  }
  return "hace un momento";
}

export function formatFullDateTime(value?: string | Date | null): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return fullDateFormatter ? fullDateFormatter.format(date) : date.toLocaleString();
}
