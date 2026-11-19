import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ensurePatientProfile } from './ensure-patient-profile';

export interface ResolvePatientInput {
  /** Branch of the facility (preferred) or clinic id. */
  branchId?: string | null;
  clinicId?: string | null;
  doctorId?: string | null;
  patientId?: string | null;
  userId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  /** "First Last" when the caller only has one field. */
  fullName?: string | null;
  phone?: string | null;
  birthDate?: string | Date | null;
}

export type PatientMatch = 'patientId' | 'userId' | 'clinicPhone' | 'accountPhone' | 'created';

export interface ResolvedPatient {
  patient: PatientEntity;
  matchedBy: PatientMatch;
  created: boolean;
}

/** Digits only, Algerian numbers reduced to their 9 significant digits (0555… / +213555… → 555…). */
export function normalizePhone(raw?: string | null): string {
  const d = String(raw ?? '').replace(/\D+/g, '');
  if (!d) return '';
  if (d.startsWith('00213')) return d.slice(5);
  if (d.startsWith('213') && d.length >= 12) return d.slice(3);
  if (d.startsWith('0')) return d.slice(1);
  return d;
}

const norm = (s?: string | null) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

function splitName(input: ResolvePatientInput): { firstName: string; lastName: string } {
  if (input.firstName || input.lastName) {
    return { firstName: (input.firstName ?? '').trim(), lastName: (input.lastName ?? '').trim() };
  }
  const parts = String(input.fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

function sameDay(a?: string | Date | null, b?: string | Date | null): boolean {
  if (!a || !b) return false;
  const da = new Date(a), db = new Date(b);
  return !isNaN(+da) && !isNaN(+db) && da.toISOString().slice(0, 10) === db.toISOString().slice(0, 10);
}

/**
 * Finds the patient record a queue ticket / appointment is about, or creates
 * it, so every entry points at a real patient and the doctor can start the
 * consultation straight away.
 *
 * Order: patientId → account (userId) → same-facility patient with this phone
 * and name → Shiffa account with this phone and name → new facility patient.
 * Phone alone is never enough when several people share it (a parent booking
 * for a child): the name (or birth date) must match too.
 */
@Injectable()
export class PatientResolverService {
  private readonly logger = new Logger(PatientResolverService.name);

  constructor(private readonly dataSource: DataSource) {}

  async resolveOrCreate(input: ResolvePatientInput, manager?: EntityManager): Promise<ResolvedPatient> {
    const m = manager ?? this.dataSource.manager;
    const branchId = await this.resolveBranchId(m, input.branchId || input.clinicId);
    const patients = m.getRepository(PatientEntity);

    // 1. Explicit patient
    if (input.patientId) {
      const p = await patients.findOne({ where: { id: input.patientId } });
      if (p) return this.done(m, p, 'patientId', false, branchId, input.doctorId);
    }

    // 2. Shiffa account
    if (input.userId) {
      const user = await m.getRepository(UserEntity).findOne({ where: { id: input.userId } });
      const p = user ? await ensurePatientProfile(m, user) : null;
      if (p) return this.done(m, p, 'userId', false, branchId, input.doctorId);
    }

    const { firstName, lastName } = splitName(input);
    const phone = normalizePhone(input.phone);
    const nameKey = norm(`${firstName} ${lastName}`);

    // 3. Same facility, same phone (+ name or birth date)
    if (phone && branchId) {
      const candidates = await this.facilityPatientsWithPhone(m, branchId, phone);
      const hit = this.pickByIdentity(candidates, nameKey, input.birthDate);
      if (hit) return this.done(m, hit, 'clinicPhone', false, branchId, input.doctorId);
    }

    // 4. Existing Shiffa account with this phone (+ name when given)
    if (phone) {
      const variants = [`0${phone}`, `+213${phone}`, `213${phone}`, phone];
      const users = await m.getRepository(UserEntity).find({ where: { phoneNumber: In(variants) } });
      const user = users.find((u) => !nameKey || norm(`${u.firstName} ${u.lastName}`) === nameKey);
      if (user) {
        const p = await ensurePatientProfile(m, user);
        if (p) return this.done(m, p, 'accountPhone', false, branchId, input.doctorId);
      }
    }

    // 5. New facility patient (no account)
    if (!firstName && !lastName) {
      throw new BadRequestException('Patient name is required');
    }
    const created = await patients.save(
      patients.create({
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        phoneNumber: input.phone ? String(input.phone).trim() : undefined,
        dateOfBirth: input.birthDate ? new Date(input.birthDate) : undefined,
        branchId: branchId ?? undefined,
      } as Partial<PatientEntity>),
    );
    this.logger.log(`Created facility patient ${created.id} (branch ${branchId ?? '—'})`);
    return this.done(m, created, 'created', true, branchId, input.doctorId);
  }

  // ── helpers ────────────────────────────────────────────────────────

  private async done(
    m: EntityManager,
    patient: PatientEntity,
    matchedBy: PatientMatch,
    created: boolean,
    branchId: string | null,
    doctorId?: string | null,
  ): Promise<ResolvedPatient> {
    if (branchId) await this.linkBranch(m, patient.id, branchId);
    if (doctorId) await this.linkDoctor(m, patient.id, doctorId, branchId);
    return { patient, matchedBy, created };
  }

  private async resolveBranchId(m: EntityManager, id?: string | null): Promise<string | null> {
    if (!id) return null;
    const repo = m.getRepository(ClinicBranchEntity);
    const branch = await repo.findOne({ where: { id }, select: ['id'] });
    if (branch) return branch.id;
    const main = await repo.findOne({
      where: { clinicId: id },
      select: ['id'],
      order: { isMainBranch: 'DESC', createdAt: 'ASC' } as any,
    });
    return main?.id ?? null;
  }

  /** Patients of the facility (all its branches) whose phone matches. Phones are encrypted → compared after load. */
  private async facilityPatientsWithPhone(m: EntityManager, branchId: string, phone: string): Promise<PatientEntity[]> {
    const branchIds: string[] = (
      await m.query(
        `SELECT b.id FROM clinic_branch b
         WHERE b.clinic_id = (SELECT clinic_id FROM clinic_branch WHERE id = $1)`,
        [branchId],
      )
    ).map((r: any) => r.id);
    if (!branchIds.length) return [];
    const list = await m
      .getRepository(PatientEntity)
      .createQueryBuilder('p')
      .leftJoin('patient_clinic', 'pc', 'pc.patient_id = p.id AND pc.branch_id IN (:...ids) AND pc."isActive" = true', { ids: branchIds })
      .where('(p.branch_id IN (:...ids) OR pc.id IS NOT NULL)', { ids: branchIds })
      .andWhere('p."isArchived" = false')
      .getMany();
    return list.filter((p) => normalizePhone(p.phoneNumber) === phone);
  }

  private pickByIdentity(candidates: PatientEntity[], nameKey: string, birthDate?: string | Date | null): PatientEntity | null {
    if (!candidates.length) return null;
    const byName = nameKey ? candidates.filter((p) => norm(`${p.firstName} ${p.lastName}`) === nameKey) : [];
    if (byName.length === 1) return byName[0];
    if (birthDate) {
      const pool = byName.length ? byName : candidates;
      const byBirth = pool.filter((p) => sameDay(p.dateOfBirth, birthDate));
      if (byBirth.length === 1) return byBirth[0];
    }
    // No name given and a single person uses this phone: same patient.
    if (!nameKey && candidates.length === 1) return candidates[0];
    return byName[0] ?? null;
  }

  private async linkBranch(m: EntityManager, patientId: string, branchId: string) {
    const repo = m.getRepository(PatientClinicEntity);
    const existing = await repo.findOne({ where: { patientId, branchId } });
    if (existing) {
      if (!existing.isActive) await repo.update(existing.id, { isActive: true });
      return;
    }
    try {
      await repo.save(repo.create({ patientId, branchId }));
    } catch (e: any) {
      if (e?.code !== '23505') throw e;
    }
  }

  private async linkDoctor(m: EntityManager, patientId: string, doctorId: string, branchId: string | null) {
    const repo = m.getRepository(PatientDoctorEntity);
    const existing = await repo.findOne({ where: { patientId, doctorId } });
    if (existing) {
      if (!existing.isActive) await repo.update(existing.id, { isActive: true });
      return;
    }
    try {
      await repo.save(repo.create({ patientId, doctorId, branchId: branchId ?? undefined }));
    } catch (e: any) {
      if (e?.code !== '23505') throw e;
    }
  }
}
