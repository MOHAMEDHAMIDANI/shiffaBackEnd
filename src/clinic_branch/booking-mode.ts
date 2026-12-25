import { DataSource } from 'typeorm';

/**
 * How patients may come, chosen by the owner:
 *  - per branch: appointmentPreferences.bookingMode (APPOINTMENTS | QUEUE | BOTH),
 *  - per doctor: doctor_branch_associations.booking_mode overrides the branch.
 * Nothing set = BOTH (what every branch did before the setting existed).
 * The queue itself stays one shared queue or one per doctor (branch schedulingMode).
 */
export type BookingMode = 'APPOINTMENTS' | 'QUEUE' | 'BOTH';
export const BOOKING_MODES: BookingMode[] = ['APPOINTMENTS', 'QUEUE', 'BOTH'];

const valid = (v: unknown): BookingMode | null => (BOOKING_MODES.includes(v as BookingMode) ? (v as BookingMode) : null);

/** The doctor's own setting first, then the branch's. */
export const pickBookingMode = (doctorMode: unknown, branchMode: unknown): BookingMode => valid(doctorMode) ?? valid(branchMode) ?? 'BOTH';

export async function resolveBookingMode(
  dataSource: DataSource,
  branchId: string | null | undefined,
  doctorId?: string | null,
): Promise<BookingMode> {
  if (!branchId) return 'BOTH';
  const [row] = await dataSource.query(
    `SELECT b."appointmentPreferences"->>'bookingMode' AS branch_mode,
            (SELECT dba.booking_mode FROM doctor_branch_associations dba
              WHERE dba.branch_id = b.id AND dba.doctor_id = $2 LIMIT 1) AS doctor_mode
       FROM clinic_branch b WHERE b.id = $1`,
    [branchId, doctorId ?? null],
  );
  return pickBookingMode(row?.doctor_mode, row?.branch_mode);
}

export const allowsAppointments = (m: BookingMode) => m !== 'QUEUE';
export const allowsQueue = (m: BookingMode) => m !== 'APPOINTMENTS';
