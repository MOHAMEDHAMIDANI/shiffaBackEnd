import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccessPolicyEntity } from './entity/access_policy.entity';

@Injectable()
export class AccessPolicyRepository {
  constructor(
    @InjectRepository(AccessPolicyEntity)
    private readonly accessPolicyRepository: Repository<AccessPolicyEntity>,
  ) {}

  async findByPermissionId(
    permissionId: string,
  ): Promise<AccessPolicyEntity | null> {
    return this.accessPolicyRepository.findOne({
      where: { permissionId },
    });
  }

  async upsertPolicy(
    permissionId: string,
    payload: Partial<AccessPolicyEntity>,
  ): Promise<AccessPolicyEntity> {
    const existing = await this.findByPermissionId(permissionId);
    if (existing) {
      const updated = this.accessPolicyRepository.merge(existing, payload);
      return this.accessPolicyRepository.save(updated);
    }

    const created = this.accessPolicyRepository.create({
      permissionId,
      ...payload,
    });
    return this.accessPolicyRepository.save(created);
  }

  async deactivate(permissionId: string): Promise<void> {
    await this.accessPolicyRepository.update(
      { permissionId },
      { isActive: false },
    );
  }
}
