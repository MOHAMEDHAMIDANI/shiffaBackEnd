import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * Hospitals work with tickets per service, never appointments. Applied to the
 * booking routes only: clinics (and every existing appointment) are untouched.
 * The facility is read from the slot being booked, else from clinicId /
 * branchId in the body.
 */
@Injectable()
export class NoHospitalAppointmentsGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const body = context.switchToHttp().getRequest()?.body ?? {};
    const slotId = typeof body.slotId === 'string' ? body.slotId : null;
    const facilityId =
      (typeof body.branchId === 'string' && body.branchId) ||
      (typeof body.clinicId === 'string' && body.clinicId) ||
      null;
    if (!slotId && !facilityId) return true;

    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if ((slotId && !UUID.test(slotId)) || (facilityId && !UUID.test(facilityId))) return true; // DTO validation answers

    const [row] = await this.dataSource.query(
      `SELECT c.facility_type AS own, p.facility_type AS parent
         FROM clinic c LEFT JOIN clinic p ON p.id = c.parent_clinic_id
        WHERE c.id = COALESCE(
                (SELECT COALESCE(b.clinic_id, s.clinic_id) FROM appointment_slot s
                   LEFT JOIN clinic_branch b ON b.id = s.branch_id WHERE s.id = $1),
                (SELECT clinic_id FROM clinic_branch WHERE id = $2),
                $2)
        LIMIT 1`,
      [slotId, facilityId],
    );
    if (row?.own === 'HOSPITAL' || row?.parent === 'HOSPITAL') {
      throw new BadRequestException({
        code: 'HOSPITAL_NO_APPOINTMENTS',
        message: 'Hospitals work with tickets: take a ticket for the service instead',
      });
    }
    return true;
  }
}
