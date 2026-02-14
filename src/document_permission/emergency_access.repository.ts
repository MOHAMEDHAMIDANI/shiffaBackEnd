import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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

  async updateReview(accessId: string, payload: Partial<EmergencyAccessEntity>): Promise<void> {
    await this.emergencyAccessRepository.update({ id: accessId }, payload);
  }
}
