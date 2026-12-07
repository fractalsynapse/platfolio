const easternDate = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: 'numeric', day: 'numeric' });
const easternOffset = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset', hour: 'numeric' });
const hour = 3_600_000;
const day = 24 * hour;

/** Digests use the same Eastern calendar schedule before and after a daylight saving change. */
export function nextNotificationDigest(frequency: 'daily' | 'weekly', now: Date): string {
  const parts = new Map(easternDate.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  const localDay = Date.UTC(parts.get('year')!, parts.get('month')! - 1, parts.get('day')!);
  const atNine = (date: number) => {
    const offset = easternOffset.formatToParts(new Date(date + 16 * hour)).find(({ type }) => type === 'timeZoneName')!.value;
    return date + (9 - Number(offset.slice(3))) * hour;
  };
  const daily = frequency === 'daily';
  const first = localDay + (daily ? 0 : (8 - new Date(localDay).getUTCDay()) % 7) * day;
  const next = atNine(first);
  return new Date(next > now.getTime() ? next : atNine(first + (daily ? 1 : 7) * day)).toISOString();
}
