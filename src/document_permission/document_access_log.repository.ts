import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { MoreThan, Repository } from 'typeorm';
import { DocumentAccessLogEntity } from './entity/document_access_log.entity';

@Injectable()
export class DocumentAccessLogRepository {
  constructor(
    @InjectRepository(DocumentAccessLogEntity)
    private readonly accessLogRepository: Repository<DocumentAccessLogEntity>,
  ) {}

  async logAccess(
    payload: Partial<DocumentAccessLogEntity>,
  ): Promise<DocumentAccessLogEntity> {
    const log = this.accessLogRepository.create(payload);
    return this.accessLogRepository.save(log);
  }

  async findByDocument(
    documentId: string,
    limit: number = 100,
  ): Promise<DocumentAccessLogEntity[]> {
    return this.accessLogRepository.find({
      where: { documentId },
      order: { accessedAt: 'DESC' },
      take: limit,
    });
  }

  async findByUser(
    userId: string,
    limit: number = 100,
  ): Promise<DocumentAccessLogEntity[]> {
    return this.accessLogRepository.find({
      where: { accessedBy: userId },
      relations: ['document', 'document.user'],
      order: { accessedAt: 'DESC' },
      take: limit,
    });
  }

  async findByPermission(
    permissionId: string,
    limit: number = 100,
  ): Promise<DocumentAccessLogEntity[]> {
    return this.accessLogRepository.find({
      where: { permissionId },
      order: { accessedAt: 'DESC' },
      take: limit,
    });
  }

  async countTotal(): Promise<number> {
    return this.accessLogRepository.count();
  }

  async countDistinctUsers(): Promise<number> {
    const result = await this.accessLogRepository
      .createQueryBuilder('log')
      .select('COUNT(DISTINCT log.accessedBy)', 'count')
      .getRawOne();
    return Number(result?.count ?? 0);
  }

  async countDistinctDocuments(): Promise<number> {
    const result = await this.accessLogRepository
      .createQueryBuilder('log')
      .select('COUNT(DISTINCT log.documentId)', 'count')
      .getRawOne();
    return Number(result?.count ?? 0);
  }

  async countAuthorized(): Promise<number> {
    return this.accessLogRepository.count({ where: { wasAuthorized: true } });
  }

  async countUnauthorized(): Promise<number> {
    return this.accessLogRepository.count({ where: { wasAuthorized: false } });
  }

  async averageDurationSeconds(): Promise<number> {
    const result = await this.accessLogRepository
      .createQueryBuilder('log')
      .select('AVG(log.durationSeconds)', 'avg')
      .where('log.durationSeconds IS NOT NULL')
      .getRawOne();
    return Number(result?.avg ?? 0);
  }

  async countAccessesSince(
    userId: string,
    documentId: string | undefined,
    since: Date,
    accessType?: string,
  ): Promise<number> {
    return this.accessLogRepository.count({
      where: {
        accessedBy: userId,
        documentId: documentId ?? undefined,
        accessType: accessType ? (accessType as any) : undefined,
        accessedAt: MoreThan(since),
      },
    });
  }
}
