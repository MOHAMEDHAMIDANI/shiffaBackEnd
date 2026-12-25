import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { facilityPagePath } from 'src/common/utils/facility-page';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Injectable()
export class PatientClinicRepository {
  constructor(
    @InjectRepository(PatientClinicEntity)
    private readonly patientClinicRepository: Repository<PatientClinicEntity>,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly dataSource: DataSource,
  ) {}

  async getClinicsForPatient(patientId: string): Promise<ClinicBranchEntity[]> {
    const associations = await this.patientClinicRepository.find({
      where: { patientId, isActive: true },
      select: ['branchId'],
    });
    return this.clinicBranchRepository.findByIds(
      associations.map((a) => a.branchId),
    );
  }

  /**
   * "My facilities" for the patient portal: clinics the patient is linked to,
   * plus every radiology center, lab and pharmacy they used (orders, exams,
   * pharmacy requests, favourite pharmacies). Facilities without a direct
   * link are shown through their main branch. Internal departments carry
   * their parent's name so the page can say "part of <parent>".
   */
  async getFacilitiesForPatient(patientId: string, userId: string) {
    const links = await this.patientClinicRepository.find({
      where: { patientId, isActive: true },
      select: ['branchId'],
    });
    const used: { branch_id: string }[] = await this.dataSource.query(
      `WITH fac AS (
         SELECT unnest(ARRAY[o.destination_clinic_id, o.clinic_id]) AS clinic_id
           FROM ancillary_order o WHERE o.patient_id = $1
         UNION SELECT r.clinic_id FROM pharmacy_rx_request r WHERE r.user_id = $2
         UNION SELECT f.clinic_id FROM patient_favorite_pharmacy f WHERE f.user_id = $2
       )
       SELECT DISTINCT ON (b.clinic_id) b.id AS branch_id
         FROM clinic_branch b
         JOIN clinic c ON c.id = b.clinic_id
        WHERE b.clinic_id IN (SELECT clinic_id FROM fac WHERE clinic_id IS NOT NULL)
          AND c.facility_type IN ('RADIOLOGY', 'LABORATORY', 'PHARMACY')
          AND c."isActive" IS NOT FALSE
        ORDER BY b.clinic_id, b."isMainBranch" DESC NULLS LAST, b."createdAt" ASC`,
      [patientId, userId],
    );
    const linkedClinicIds = new Set<string>();
    const branches = await this.clinicBranchRepository.findByIds(links.map((l) => l.branchId));
    branches.forEach((b) => linkedClinicIds.add(b.clinicId));
    // A facility already linked through one of its branches is not added twice.
    const extra = (await this.clinicBranchRepository.findByIds(used.map((u) => u.branch_id)))
      .filter((b) => !linkedClinicIds.has(b.clinicId));
    const all = [...branches, ...extra];

    const parentIds = [...new Set(all.map((b) => b.clinic?.parentClinicId).filter(Boolean))] as string[];
    const parents: { id: string; name: string; subdomain: string }[] = parentIds.length
      ? await this.dataSource.query(`SELECT id, name, subdomain FROM clinic WHERE id = ANY($1::uuid[])`, [parentIds])
      : [];
    const parentById = new Map(parents.map((p) => [p.id, p]));
    return all.map((b) => {
      const parent = b.clinic?.parentClinicId ? parentById.get(b.clinic.parentClinicId) : undefined;
      return Object.assign(b, {
        facilityType: b.clinic?.facilityType ?? 'CLINIC',
        parentName: parent?.name ?? null,
        parentSubdomain: parent?.subdomain ?? null,
        pagePath: facilityPagePath({
          clinicId: b.clinicId,
          branchId: b.id,
          subdomain: b.clinic?.subdomain,
          parentClinicId: b.clinic?.parentClinicId,
          parentSubdomain: parent?.subdomain,
        }),
      });
    });
  }
}
