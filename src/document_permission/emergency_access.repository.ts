import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { EmergencyAccessEntity } from './entity/emergency_access.entity';

@Injectable()
export class EmergencyAccessRepository {
  constructor(
    @InjectRepository(EmergencyAccessEntity)
    private readonly emergencyAccessRepository: Repository<EmergencyAccessEntity>,
  ) {}

  async createAccess(
    payload: Partial<EmergencyAccessEntity>,
  ): Promise<EmergencyAccessEntity> {
    const access = this.emergencyAccessRepository.create(payload);
    return this.emergencyAccessRepository.save(access);
  }

  async findPendingReviews(): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository.find({
      where: { reviewStatus: 'PENDING' },
      order: { accessedAt: 'DESC' },
    });
  }

  async countTotal(): Promise<number> {
    return this.emergencyAccessRepository.count();
  }

  async countPending(): Promise<number> {
    return this.emergencyAccessRepository.count({
      where: { reviewStatus: 'PENDING' },
    });
  }

  async findById(accessId: string): Promise<EmergencyAccessEntity | null> {
    return this.emergencyAccessRepository.findOne({
      where: { id: accessId },
    });
  }

  async findByUser(
    userId: string,
    limit: number = 100,
  ): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository.find({
      where: { accessedBy: userId },
      order: { accessedAt: 'DESC' },
      take: limit,
    });
  }

  async updateReview(
    accessId: string,
    payload: Partial<EmergencyAccessEntity>,
  ): Promise<void> {
    await this.emergencyAccessRepository.update({ id: accessId }, payload);
  }

  /** Count how many emergency accesses a doctor has made today */
  async countByDoctorToday(doctorId: string): Promise<number> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return this.emergencyAccessRepository.count({
      where: {
        accessedBy: doctorId,
        accessedAt: MoreThan(startOfDay),
      },
    });
  }

  /** Find the most recent emergency access by this doctor for this patient */
  async findRecentByDoctorAndPatient(
    doctorId: string,
    patientId: string,
    sinceMinutes: number = 30,
  ): Promise<EmergencyAccessEntity | null> {
    const since = new Date(Date.now() - sinceMinutes * 60 * 1000);
    return this.emergencyAccessRepository.findOne({
      where: {
        accessedBy: doctorId,
        patientId,
        accessedAt: MoreThan(since),
      },
      order: { accessedAt: 'DESC' },
    });
  }

  /** Emergency accesses on a patient's record — patientId may hold the user id or the patient record id. */
  async findByPatientUser(userId: string, limit = 100): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository
      .createQueryBuilder('ea')
      .where('ea.patientId = :uid OR ea.patientId IN (SELECT p.id FROM patient p WHERE p.user_id = :uid)', { uid: userId })
      .orderBy('ea.accessedAt', 'DESC')
      .take(limit)
      .getMany();
  }

  async markPatientNotified(accessId: string): Promise<void> {
    await this.emergencyAccessRepository.update(accessId, { patientNotified: true, patientNotifiedAt: new Date() } as any);
  }
}
