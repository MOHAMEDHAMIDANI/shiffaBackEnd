import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PermissionRequestEntity } from './entity/permission_request.entity';

@Injectable()
export class PermissionRequestRepository {
  constructor(
    @InjectRepository(PermissionRequestEntity)
    private readonly permissionRequestRepository: Repository<PermissionRequestEntity>,
  ) {}

  async createRequest(
    payload: Partial<PermissionRequestEntity>,
  ): Promise<PermissionRequestEntity> {
    const request = this.permissionRequestRepository.create(payload);
    return this.permissionRequestRepository.save(request);
  }

  async findById(requestId: string): Promise<PermissionRequestEntity | null> {
    return this.permissionRequestRepository.findOne({
      where: { id: requestId },
    });
  }

  async findPending(): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.find({
      where: { status: 'PENDING' },
      order: { requestedAt: 'DESC' },
    });
  }

  async findByRequester(userId: string): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.find({
      where: { requestedBy: userId },
      order: { requestedAt: 'DESC' },
    });
  }

  async findPendingByRequesterAndDocuments(
    requestedBy: string,
    documentIds: string[],
  ): Promise<PermissionRequestEntity[]> {
    if (!documentIds.length) return [];
    return this.permissionRequestRepository
      .createQueryBuilder('req')
      .where('req.requestedBy = :requestedBy', { requestedBy })
      .andWhere('req.status = :status', { status: 'PENDING' })
      .andWhere('req.documentIds && :documentIds', { documentIds })
      .orderBy('req.requestedAt', 'DESC')
      .getMany();
  }

  async findByPatient(patientId: string): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.find({
      where: { patientId },
      order: { requestedAt: 'DESC' },
    });
  }

  async findPendingByPatient(
    patientId: string,
  ): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.find({
      where: { patientId, status: 'PENDING' },
      order: { requestedAt: 'DESC' },
    });
  }

  async findByIds(ids: string[]): Promise<PermissionRequestEntity[]> {
    if (!ids.length) return [];
    return this.permissionRequestRepository.find({
      where: { id: In(ids) },
      order: { requestedAt: 'DESC' },
    });
  }

  /** PENDING → EXPIRED after 30 days or once the requested end date passed. */
  async expireStale(now: Date): Promise<number> {
    const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const res = await this.permissionRequestRepository
      .createQueryBuilder()
      .update(PermissionRequestEntity)
      .set({ status: 'EXPIRED' })
      .where('status = :pending', { pending: 'PENDING' })
      .andWhere('("requestedAt" < :cutoff OR ("requestedExpiryDate" IS NOT NULL AND "requestedExpiryDate" < :now))', { cutoff, now })
      .execute();
    return res.affected ?? 0;
  }
}
