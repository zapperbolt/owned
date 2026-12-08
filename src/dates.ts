/** Dates are plain 'YYYY-MM-DD' strings throughout: they sort and compare as text. */

const DAY = 86_400_000;

function toUtc(d: string): number {
  return Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
}

export function addDays(d: string, n: number): string {
  return new Date(toUtc(d) + n * DAY).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY);
}

/** Today's date, plus weekday and hour, in an IANA timezone. */
export function localNow(timeZone: string, now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", hourCycle: "h23", weekday: "short",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday as string, // "Sun", "Mon", ...
    hour: Number(parts.hour),
  };
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** '08 Dec' */
export function short(d: string): string {
  return `${d.slice(8, 10)} ${MON[Number(d.slice(5, 7)) - 1]}`;
}

/** 'Tue 08 Dec' */
export function long(d: string): string {
  return `${WD[new Date(toUtc(d)).getUTCDay()]} ${short(d)}`;
}
