import { ClinicBranchEntity } from './entity/clinic_branch.entity';

export type SchedulingMode = 'PER_DOCTOR' | 'SHARED';

export const isSharedBranch = (branch?: Pick<ClinicBranchEntity, 'schedulingMode'> | null): boolean =>
  branch?.schedulingMode === 'SHARED';

/** Queue options an owner may edit (anything else in the payload is ignored). */
const QUEUE_KEYS = ['holdBehavior', 'autoCallNext', 'maxQueueSize', 'onlineJoinEnabled', 'displayConfig'] as const;

/**
 * Applies the scheduling mode and queue options from an update payload.
 * Keeps the legacy `branchQueueSettings.useSharedQueue` flag in sync with the
 * mode so older readers stay consistent.
 */
export function applySchedulingSettings(
  branch: ClinicBranchEntity,
  input: { schedulingMode?: SchedulingMode; branchQueueSettings?: Record<string, any> | null },
): void {
  const settings: Record<string, any> = { ...(branch.branchQueueSettings ?? {}) };
  if (input.branchQueueSettings && typeof input.branchQueueSettings === 'object') {
    for (const k of QUEUE_KEYS) {
      if (k in input.branchQueueSettings) settings[k] = input.branchQueueSettings[k];
    }
  }
  if (input.schedulingMode === 'PER_DOCTOR' || input.schedulingMode === 'SHARED') {
    branch.schedulingMode = input.schedulingMode;
  }
  settings.useSharedQueue = branch.schedulingMode === 'SHARED';
  branch.branchQueueSettings = settings as any;
}

const DAY_KEYS: Record<string, number> = {
  sun: 0, sunday: 0, dim: 0, dimanche: 0,
  mon: 1, monday: 1, lun: 1, lundi: 1,
  tue: 2, tuesday: 2, mar: 2, mardi: 2,
  wed: 3, wednesday: 3, mer: 3, mercredi: 3,
  thu: 4, thursday: 4, jeu: 4, jeudi: 4,
  fri: 5, friday: 5, ven: 5, vendredi: 5,
  sat: 6, saturday: 6, sam: 6, samedi: 6,
};

/**
 * Whether a branch is open on a weekday (0 = Sunday). `openDays` is stored in
 * several shapes (array of fr/en day names, or an object map); anything
 * unreadable counts as open so a branch is never silently closed.
 */
export function isBranchOpenOn(openDays: unknown, weekday: number): boolean {
  let days: any = openDays;
  if (typeof days === 'string') {
    try { days = JSON.parse(days); } catch { days = days.split(','); }
  }
  let open: number[] = [];
  if (Array.isArray(days)) {
    open = days.map((d) => DAY_KEYS[String(d).trim().toLowerCase()]).filter((n) => n !== undefined);
  } else if (days && typeof days === 'object') {
    open = Object.entries(days)
      .filter(([, v]) => !!v)
      .map(([k]) => DAY_KEYS[k.trim().toLowerCase()])
      .filter((n) => n !== undefined);
  }
  if (!open.length) return true;
  return open.includes(weekday);
}
