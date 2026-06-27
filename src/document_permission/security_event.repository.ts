import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { SecurityEventEntity } from './entity/security_event.entity';

@Injectable()
export class SecurityEventRepository {
  constructor(
    @InjectRepository(SecurityEventEntity)
    private readonly securityEventRepository: Repository<SecurityEventEntity>,
  ) {}

  async createEvent(
    payload: Partial<SecurityEventEntity>,
  ): Promise<SecurityEventEntity> {
    const event = this.securityEventRepository.create(payload);
    return this.securityEventRepository.save(event);
  }

  async findById(eventId: string): Promise<SecurityEventEntity | null> {
    return this.securityEventRepository.findOne({
      where: { id: eventId },
    });
  }

  async countTotal(): Promise<number> {
    return this.securityEventRepository.count();
  }

  async countBySeverity(
    severity: SecurityEventEntity['severity'],
  ): Promise<number> {
    return this.securityEventRepository.count({ where: { severity } });
  }

  async countReviewed(): Promise<number> {
    return this.securityEventRepository.count({ where: { reviewed: true } });
  }

  async countPendingReview(): Promise<number> {
    return this.securityEventRepository.count({ where: { reviewed: false } });
  }

  async findByFilters(
    filters: Partial<SecurityEventEntity>,
  ): Promise<SecurityEventEntity[]> {
    return this.securityEventRepository.find({
      where: filters,
      order: { detectedAt: 'DESC' },
    });
  }
}
