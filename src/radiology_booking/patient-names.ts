import { In, Repository } from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';

/**
 * Patient names / phones are encrypted at rest: load them through the
 * entity (decrypting transformer), never from raw SQL.
 */
export async function attachPatientNames<T extends { patientId?: string | null }>(
  patientRepo: Repository<PatientEntity>,
  rows: T[],
): Promise<T[]> {
  const ids = [...new Set(rows.map((r) => r.patientId).filter(Boolean))] as string[];
  if (!ids.length) return rows;
  const patients = await patientRepo.find({
    where: { id: In(ids) },
    select: ['id', 'firstName', 'lastName', 'phoneNumber', 'dateOfBirth', 'gender'],
  });
  const byId = new Map(patients.map((p) => [p.id, p]));
  for (const r of rows as any[]) {
    const p = byId.get(r.patientId);
    r.firstName = p?.firstName ?? null;
    r.lastName = p?.lastName ?? null;
    r.phoneNumber = p?.phoneNumber ?? null;
    r.dateOfBirth = p?.dateOfBirth ?? null;
    r.gender = p?.gender ?? null;
  }
  return rows;
}
