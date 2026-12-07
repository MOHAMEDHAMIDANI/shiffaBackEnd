/** A slot of an agenda day, times "HH:MM[:SS]". */
export interface PlanSlot {
  startTime: string;
  endTime: string;
  free: boolean;
}

const minutes = (t: string) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
};
export const hhmm = (t: string) => String(t).slice(0, 5);

/**
 * Where a booking at `time` lands in another agenda (book merge): the free slot
 * that starts at that time, else the free slot starting nearest to it, at most
 * one slot length (and at least an hour) away. null = no place that day.
 * `taken` holds "HH:MM" starts already given to other moved bookings.
 */
export function pickSlot(
  slots: PlanSlot[],
  time: string,
  taken: Set<string> = new Set(),
): { startTime: string; same: boolean } | null {
  const free = slots.filter((s) => s.free && !taken.has(hhmm(s.startTime)));
  if (!free.length) return null;
  const t = minutes(time);
  const exact = free.find((s) => minutes(s.startTime) === t);
  if (exact) return { startTime: hhmm(exact.startTime), same: true };
  const length = Math.max(
    ...free
      .map((s) => minutes(s.endTime) - minutes(s.startTime))
      .filter((n) => n > 0),
    0,
  );
  const reach = Math.max(60, length);
  let best: PlanSlot | null = null;
  for (const s of free) {
    const d = Math.abs(minutes(s.startTime) - t);
    if (d > reach) continue;
    if (!best || d < Math.abs(minutes(best.startTime) - t)) best = s;
  }
  return best ? { startTime: hhmm(best.startTime), same: false } : null;
}
