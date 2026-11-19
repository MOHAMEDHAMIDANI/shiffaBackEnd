import { EntityManager } from 'typeorm';
import { Logger } from '@nestjs/common';
import { PatientEntity } from './entity/patient.entity';

const logger = new Logger('EnsurePatientProfile');

/**
 * Every Shiffa account has a patient profile, whatever its main role: a
 * doctor is also a patient, a staff member too. Their professional data and
 * their own health data stay in separate rows.
 *
 * Idempotent: does nothing when the profile exists. Names go through the
 * entity so the encryption transformer applies (never insert them with raw
 * SQL). Never throws: a missing profile must not block a login or an invite.
 */
export async function ensurePatientProfile(
  manager: EntityManager,
  user: { id: string; firstName?: string | null; lastName?: string | null; phoneNumber?: string | null } | null | undefined,
): Promise<PatientEntity | null> {
  if (!user?.id) return null;
  const repo = manager.getRepository(PatientEntity);
  try {
    const existing = await repo.findOne({ where: { userId: user.id } });
    if (existing) return existing;
    return await repo.save(
      repo.create({
        userId: user.id,
        firstName: user.firstName ?? undefined,
        lastName: user.lastName ?? undefined,
        phoneNumber: user.phoneNumber ?? undefined,
      } as Partial<PatientEntity>),
    );
  } catch (err: any) {
    // Two requests at once: the unique user_id index keeps a single profile.
    if (err?.code === '23505') return repo.findOne({ where: { userId: user.id } });
    logger.warn(`Could not create the patient profile of user ${user.id}: ${err?.message ?? err}`);
    return null;
  }
}
