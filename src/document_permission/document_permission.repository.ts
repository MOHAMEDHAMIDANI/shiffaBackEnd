import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Not, Repository } from 'typeorm';
import { DocumentPermissionEntity } from './entity/document_permission.entity';

@Injectable()
export class DocumentPermissionRepository {
  constructor(
    @InjectRepository(DocumentPermissionEntity)
    private readonly documentPermissionRepository: Repository<DocumentPermissionEntity>,
  ) {}

  async createPermission(
    payload: Partial<DocumentPermissionEntity>,
  ): Promise<DocumentPermissionEntity> {
    const permission = this.documentPermissionRepository.create(payload);
    return this.documentPermissionRepository.save(permission);
  }

  async savePermission(
    permission: DocumentPermissionEntity,
  ): Promise<DocumentPermissionEntity> {
    return this.documentPermissionRepository.save(permission);
  }

  async findById(
    permissionId: string,
  ): Promise<DocumentPermissionEntity | null> {
    return this.documentPermissionRepository.findOne({
      where: { id: permissionId },
      relations: ['document', 'grantedBy'],
    });
  }

  async findActivePermission(
    granteeId: string,
    documentId: string,
  ): Promise<DocumentPermissionEntity | null> {
    // Newest non-expired active grant (several can coexist: emergency + approved).
    return this.documentPermissionRepository.findOne({
      where: {
        granteeId,
        documentId,
        isActive: true,
        expiresAt: MoreThan(new Date()),
      },
      order: { grantedAt: 'DESC' },
    });
  }

  async hasRevokedPermission(
    granteeId: string,
    documentId: string,
  ): Promise<boolean> {
    // Only an explicit revocation counts — expired grants have revokedAt = NULL.
    const revoked = await this.documentPermissionRepository.findOne({
      where: {
        granteeId,
        documentId,
        isActive: false,
        revokedAt: Not(IsNull()),
      },
      order: { revokedAt: 'DESC' },
    });
    if (!revoked) return false;
    // A newer grant after the revocation supersedes it.
    const newer = await this.documentPermissionRepository.findOne({
      where: { granteeId, documentId, grantedAt: MoreThan(revoked.revokedAt) },
      select: ['id'],
    });
    return !newer;
  }

  async findByGrantee(granteeId: string): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.find({
      where: { granteeId },
      relations: ['document'],
      order: { grantedAt: 'DESC' },
    });
  }

  async findByDocument(
    documentId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.find({
      where: { documentId },
      order: { grantedAt: 'DESC' },
    });
  }

  async findDelegationChain(
    permissionId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.find({
      where: [{ id: permissionId }, { delegatedFrom: permissionId }],
      order: { grantedAt: 'ASC' },
    });
  }

  async findActivePermissions(): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.find({
      where: { isActive: true },
    });
  }

  async findExpiredBefore(cutoff: Date): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository
      .createQueryBuilder('permission')
      .where('permission.isActive = :active', { active: true })
      .andWhere('permission.expiresAt < :cutoff', { cutoff })
      .getMany();
  }

  async countTotal(): Promise<number> {
    return this.documentPermissionRepository.count();
  }

  async countActive(): Promise<number> {
    return this.documentPermissionRepository.count({
      where: { isActive: true },
    });
  }

  async countExpired(now: Date): Promise<number> {
    const result = await this.documentPermissionRepository
      .createQueryBuilder('permission')
      .select('COUNT(*)', 'count')
      .where('permission.expiresAt IS NOT NULL')
      .andWhere('permission.expiresAt < :now', { now })
      .getRawOne();
    return Number(result?.count ?? 0);
  }

  async countRevoked(): Promise<number> {
    return this.documentPermissionRepository.count({
      where: { isActive: false },
    });
  }

  async findByPatient(patientId: string): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.find({
      where: { patientId },
      relations: ['document'],
      order: { grantedAt: 'DESC' },
    });
  }
}
