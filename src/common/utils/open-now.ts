const DAY_KEYS = [
  ['dim', 'sun', 'sunday', 'dimanche'],
  ['lun', 'mon', 'monday', 'lundi'],
  ['mar', 'tue', 'tuesday', 'mardi'],
  ['mer', 'wed', 'wednesday', 'mercredi'],
  ['jeu', 'thu', 'thursday', 'jeudi'],
  ['ven', 'fri', 'friday', 'vendredi'],
  ['sam', 'sat', 'saturday', 'samedi'],
];

export interface OpeningHours {
  openingTime?: string | null;
  closingTime?: string | null;
  openDays?: unknown;
  /** Closed by hand by the facility */
  openState?: boolean | null;
  openStatus?: boolean | null;
}

const minutes = (t?: string | null) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t ?? ''));
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Day of the week (0 = Sunday) and minutes since midnight in Algeria. */
function algeriaNow(now: Date) {
  // Algeria is UTC+1 all year (no summer time)
  const d = new Date(now.getTime() + 60 * 60 * 1000);
  return { day: d.getUTCDay(), min: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

const worksOn = (days: unknown, day: number) => {
  if (!Array.isArray(days) || !days.length) return true; // not filled in: hours only
  return days.some((d) => DAY_KEYS[day].includes(String(d).toLowerCase()));
};

/** Open right now, from the opening days and hours (the stored flag only says "closed by hand"). */
export function isOpenNow(b: OpeningHours, now = new Date()): boolean {
  if (b.openState === false || b.openStatus === false) return false;
  const open = minutes(b.openingTime);
  const close = minutes(b.closingTime);
  if (open == null || close == null) return false;
  const { day, min } = algeriaNow(now);
  if (open === close) return worksOn(b.openDays, day); // round the clock
  if (open < close) return worksOn(b.openDays, day) && min >= open && min < close;
  // Night hours (20:00 - 06:00): after midnight it is still the previous day's opening
  return (worksOn(b.openDays, day) && min >= open) || (worksOn(b.openDays, (day + 6) % 7) && min < close);
}
