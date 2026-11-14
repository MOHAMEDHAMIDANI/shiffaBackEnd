/**
 * Standard legal annual leave entitlement in days (Algerian Labor Law 90-11, 2.5 days / month).
 */
export const DEFAULT_ANNUAL_LEAVE_DAYS = 30;

/**
 * Maximum leave credit balance cap.
 * Credits cannot be added beyond this cap, and annual renewal is skipped if already maxed.
 */
export const MAX_LEAVE_CREDIT_BALANCE = 30;

export interface AnniversaryRenewalCycle {
  isDue: boolean;
  yearsOfService: number;
  anniversaryDate: Date;
  cycleKey: string;
}

/**
 * Evaluates whether an employee or doctor is due for anniversary-based annual leave renewal.
 *
 * Rules:
 * 1. Year 0 (Onboarding): Member receives 30 days initial credit on join/creation date.
 * 2. Anniversaries occur every full year (Year 1, 2, 3...) on the anniversary of joinDate.
 * 3. An anniversary cycle is eligible if asOfDate >= anniversaryDate_k and has not yet been processed.
 * 4. Leap year (Feb 29) joins are handled cleanly as Feb 28 on non-leap years.
 */
export function getAnniversaryRenewalCycle(
  joinDate: Date | string | null | undefined,
  asOfDate: Date = new Date(),
): AnniversaryRenewalCycle | null {
  if (!joinDate) return null;
  const join = new Date(joinDate);
  if (isNaN(join.getTime())) return null;

  const currentYear = asOfDate.getFullYear();
  const joinYear = join.getFullYear();

  // Determine the anniversary date for the current calendar year
  const annivMonth = join.getMonth();
  let annivDay = join.getDate();

  // Handling Feb 29 for non-leap years
  if (annivMonth === 1 && annivDay === 29) {
    const isLeap =
      (currentYear % 4 === 0 && currentYear % 100 !== 0) ||
      currentYear % 400 === 0;
    if (!isLeap) annivDay = 28;
  }

  const thisYearAnniv = new Date(currentYear, annivMonth, annivDay, 0, 0, 0, 0);
  const evalDate = new Date(
    asOfDate.getFullYear(),
    asOfDate.getMonth(),
    asOfDate.getDate(),
    0,
    0,
    0,
    0,
  );

  // The latest anniversary reached as of evalDate
  let latestAnniv: Date;
  if (evalDate >= thisYearAnniv) {
    latestAnniv = thisYearAnniv;
  } else {
    // If this year's anniversary hasn't arrived yet, the latest passed anniversary was in previous year
    let prevYearDay = join.getDate();
    if (annivMonth === 1 && prevYearDay === 29) {
      const prevYear = currentYear - 1;
      const isLeap =
        (prevYear % 4 === 0 && prevYear % 100 !== 0) || prevYear % 400 === 0;
      if (!isLeap) prevYearDay = 28;
    }
    latestAnniv = new Date(currentYear - 1, annivMonth, prevYearDay, 0, 0, 0, 0);
  }

  const yearsOfService = latestAnniv.getFullYear() - joinYear;

  // If less than 1 full year of service has elapsed, member is in their first onboarding year
  if (yearsOfService < 1) {
    return null;
  }

  const dateStr = latestAnniv.toISOString().slice(0, 10);
  const cycleKey = `Anniversaire An ${yearsOfService} (${dateStr})`;

  return {
    isDue: true,
    yearsOfService,
    anniversaryDate: latestAnniv,
    cycleKey,
  };
}
