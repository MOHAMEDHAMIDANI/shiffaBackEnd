import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicOwnerEntity } from './entity/clinic_owner.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { v4 as uuidv4 } from 'uuid';
import { UserRepository } from 'src/user/user.repository';

@Injectable()
export class ClinicOwnerRepository {
  constructor(
    @InjectRepository(ClinicOwnerEntity)
    private readonly clinicOwnerRepository: Repository<ClinicOwnerEntity>,
    private readonly userRepository: UserRepository,
  ) {}
  async findOneById(id: string): Promise<ClinicOwnerEntity> {
    return this.clinicOwnerRepository.findOne({
      where: { userId: id },
      relations: [
        'clinics', 
        'clinics.branches', 
        'clinics.subscription', 
        'clinics.subscription.plan'
      ],
    });
  }
  async createCLinicOwner(
    businessLicense: string,
    user: UserEntity,
  ): Promise<ClinicOwnerEntity> {
    return this.clinicOwnerRepository.create({
      id: uuidv4(),
      businessLicense,
      user: user,
      userId: user.id,
    });
  }
  async save(clinicOwner: ClinicOwnerEntity): Promise<ClinicOwnerEntity> {
    return this.clinicOwnerRepository.save(clinicOwner);
  }

  async findByUserId(userId: string): Promise<ClinicOwnerEntity | null> {
    return this.clinicOwnerRepository.findOne({
      where: { userId },
      relations: [
        'clinics', 
        'clinics.branches', 
        'clinics.subscription', 
        'clinics.subscription.plan'
      ],
    });
  }

  async findByUserAndClinic(
    userId: string,
    clinicId: string,
  ): Promise<ClinicOwnerEntity | null> {
    const owner = await this.clinicOwnerRepository.findOne({
      where: { userId },
      relations: ['clinics'],
    });
    if (!owner) return null;
    const ownsClinic = owner.clinics?.some((c) => c.id === clinicId);
    return ownsClinic ? owner : null;
  }
}
