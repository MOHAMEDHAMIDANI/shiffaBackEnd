import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PatientAccessService } from 'src/patient/patient-access.service';

/** The lab and the branch a request works in (branchId null = every branch). */
export interface LabScope {
  clinicId: string;
  branchId: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Branch scoping for the lab portal.
 *  - Staff attached to one or more branches work only in those branches
 *    (the requested branch if it is one of theirs, else their first one).
 *  - Owners / managers / staff attached to the whole lab use the branch
 *    selected in the app (x-branch-id), or every branch when none is given.
 * A request not yet taken by a branch (doctor e-order) is visible to every
 * branch until one receives it.
 */
@Injectable()
export class LabScopeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly access: PatientAccessService,
  ) {}

  async resolve(user: any, clinicId: string, requestedBranch?: string | null): Promise<LabScope> {
    if (!(await this.access.canAccessClinic(user, clinicId))) {
      throw new ForbiddenException('No access to this lab');
    }
    const branches: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM clinic_branch WHERE clinic_id = $1`,
      [clinicId],
    );
    const own = new Set(branches.map((b) => b.id));
    const requested = requestedBranch && UUID_RE.test(requestedBranch) && own.has(requestedBranch) ? requestedBranch : null;

    if (this.access.isPlatformAdmin(user) || (await this.access.canManageClinic(user, clinicId))) {
      return { clinicId, branchId: requested };
    }
    const rows: Array<{ branch_id: string | null }> = await this.dataSource.query(
      `SELECT branch_id FROM clinic_staff WHERE user_id = $1 AND clinic_id = $2 AND status = 'ACTIVE'`,
      [user.sub, clinicId],
    );
    const restricted = rows.length > 0 && rows.every((r) => !!r.branch_id);
    if (!restricted) return { clinicId, branchId: requested };
    const allowed = rows.map((r) => r.branch_id as string).filter((b) => own.has(b));
    if (!allowed.length) throw new ForbiddenException('No access to this lab');
    return { clinicId, branchId: requested && allowed.includes(requested) ? requested : allowed[0] };
  }
}
