import {
  Injectable,
  NotFoundException,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ServiceUnitEntity } from './entity/service_unit.entity';
import { CreateServiceUnitDto } from './dto/create-service-unit.dto';

@Injectable()
export class ServiceUnitService {
  private readonly logger = new Logger(ServiceUnitService.name);

  constructor(
    @InjectRepository(ServiceUnitEntity)
    private readonly repo: Repository<ServiceUnitEntity>,
  ) {}

  async create(data: CreateServiceUnitDto): Promise<ServiceUnitEntity> {
    const entity = this.repo.create(data);
    const saved = await this.repo.save(entity);
    this.logger.log(
      `ServiceUnit created: ${saved.name} (type=${saved.type}, clinicId=${saved.clinicId}, branchId=${saved.branchId})`,
    );
    return this.findById(saved.id);
  }

  async findById(id: string): Promise<ServiceUnitEntity> {
    const entity = await this.repo.findOne({
      where: { id, isActive: true },
    });
    if (!entity) throw new NotFoundException(`ServiceUnit ${id} not found`);
    return entity;
  }

  async findByClinic(clinicId: string): Promise<ServiceUnitEntity[]> {
    return this.repo.find({
      where: { clinicId, isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async findByBranch(branchId: string): Promise<ServiceUnitEntity[]> {
    return this.repo.find({
      where: { branchId, isActive: true },
      order: { createdAt: 'ASC' },
    });
  }

  async deactivate(id: string): Promise<void> {
    await this.findById(id);
    await this.repo.update(id, { isActive: false });
  }
}
