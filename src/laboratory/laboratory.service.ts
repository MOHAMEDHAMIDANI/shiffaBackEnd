import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LaboratoryEntity } from './entity/laboratory.entity';
import { LaboratoryBranchEntity } from './entity/laboratory_branch.entity';
import { LabRequestEntity } from './entity/lab_request.entity';
import { LabResultEntity } from './entity/lab_result.entity';
import { lab_request_status } from 'src/common/enum/all.enum';

@Injectable()
export class LaboratoryService {
  private readonly logger = new Logger(LaboratoryService.name);

  constructor(
    @InjectRepository(LaboratoryEntity)
    private readonly labRepo: Repository<LaboratoryEntity>,
    @InjectRepository(LaboratoryBranchEntity)
    private readonly branchRepo: Repository<LaboratoryBranchEntity>,
    @InjectRepository(LabRequestEntity)
    private readonly requestRepo: Repository<LabRequestEntity>,
    @InjectRepository(LabResultEntity)
    private readonly resultRepo: Repository<LabResultEntity>,
  ) {}

  async createLab(ownerId: string, data: any): Promise<LaboratoryEntity> {
    const { firstBranch, ...labData } = data;
    const lab = this.labRepo.create({ ...labData, ownerId });
    const savedLab = (await this.labRepo.save(
      lab,
    )) as unknown as LaboratoryEntity;

    if (firstBranch) {
      await this.createBranch(savedLab.id, {
        ...firstBranch,
        isMainBranch: true,
      });
    }

    return this.findLabById(savedLab.id);
  }

  async createBranch(
    laboratoryId: string,
    data: any,
  ): Promise<LaboratoryBranchEntity> {
    const branch = this.branchRepo.create({ ...data, laboratoryId });
    return this.branchRepo.save(
      branch,
    ) as unknown as Promise<LaboratoryBranchEntity>;
  }

  async findLabById(id: string): Promise<LaboratoryEntity> {
    const lab = await this.labRepo.findOne({
      where: { id },
      relations: ['owner', 'branches'],
    });
    if (!lab) throw new NotFoundException(`Laboratory ${id} not found`);
    return lab;
  }

  async findLabsByOwner(ownerId: string): Promise<LaboratoryEntity[]> {
    return this.labRepo.find({
      where: { ownerId, isActive: true },
      relations: ['branches'],
    });
  }

  async findBranchesByLab(
    laboratoryId: string,
  ): Promise<LaboratoryBranchEntity[]> {
    return this.branchRepo.find({ where: { laboratoryId, isActive: true } });
  }

  async updateLab(
    id: string,
    data: Partial<LaboratoryEntity>,
  ): Promise<LaboratoryEntity> {
    await this.findLabById(id);
    await this.labRepo.update(id, data);
    return this.findLabById(id);
  }

  async searchLabs(
    query: string,
    latitude?: number,
    longitude?: number,
    radiusKm = 10,
    limit = 20,
  ): Promise<any[]> {
    const qb = this.branchRepo
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.laboratory', 'lab')
      .where('branch.isActive = :active', { active: true })
      .andWhere('lab.isActive = :lActive', { lActive: true });

    if (query) {
      qb.andWhere(
        '(lab.name ILIKE :q OR branch.address ILIKE :q OR branch.wilaya ILIKE :q)',
        { q: `%${query}%` },
      );
    }

    if (latitude !== undefined && longitude !== undefined) {
      const distanceSql = `(6371 * acos(cos(radians(${latitude})) * cos(radians(branch.latitude)) * cos(radians(branch.longitude) - radians(${longitude})) + sin(radians(${latitude})) * sin(radians(branch.latitude))))`;
      qb.andWhere(`${distanceSql} <= :radius`, { radius: radiusKm });
      qb.addSelect(distanceSql, 'distance');
      qb.orderBy('distance', 'ASC');
    }

    const { entities } = await qb.take(limit).getRawAndEntities();
    return entities;
  }

  // ─── Lab Requests ────────────────────────────────────────

  async createRequest(
    data: Partial<LabRequestEntity>,
  ): Promise<LabRequestEntity> {
    const request = this.requestRepo.create(data);
    return this.requestRepo.save(request);
  }

  async findRequestById(id: string): Promise<LabRequestEntity> {
    const request = await this.requestRepo.findOne({
      where: { id },
      relations: ['doctor', 'patient', 'lab'],
    });
    if (!request) throw new NotFoundException(`Lab request ${id} not found`);
    return request;
  }

  async getRequestsForLab(
    labId: string,
    status?: lab_request_status,
  ): Promise<LabRequestEntity[]> {
    const where: any = { labId };
    if (status) where.status = status;
    return this.requestRepo.find({
      where,
      relations: ['patient', 'doctor'],
      order: { createdAt: 'DESC' },
    });
  }

  async getRequestsForPatient(patientId: string): Promise<LabRequestEntity[]> {
    return this.requestRepo.find({
      where: { patientId },
      relations: ['lab', 'doctor'],
      order: { createdAt: 'DESC' },
    });
  }

  async getRequestsForDoctor(doctorId: string): Promise<LabRequestEntity[]> {
    return this.requestRepo.find({
      where: { doctorId },
      relations: ['lab', 'patient'],
      order: { createdAt: 'DESC' },
    });
  }

  async updateRequestStatus(
    id: string,
    status: lab_request_status,
    estimatedCompletion?: Date,
  ): Promise<LabRequestEntity> {
    const request = await this.findRequestById(id);
    request.status = status;
    if (estimatedCompletion) request.estimatedCompletion = estimatedCompletion;
    return this.requestRepo.save(request);
  }

  // ─── Lab Results ─────────────────────────────────────────

  async createResult(data: Partial<LabResultEntity>): Promise<LabResultEntity> {
    const result = this.resultRepo.create(data);
    const saved = await this.resultRepo.save(result);

    // Mark the request as completed
    await this.requestRepo.update(data.labRequestId, {
      status: lab_request_status.COMPLETED,
    });

    return saved;
  }

  async findResultByRequestId(
    requestId: string,
  ): Promise<LabResultEntity | null> {
    return this.resultRepo.findOne({
      where: { labRequestId: requestId },
      relations: ['labRequest'],
    });
  }

  async getResultsForPatient(patientId: string): Promise<any[]> {
    return this.requestRepo
      .createQueryBuilder('req')
      .leftJoinAndSelect('req.lab', 'lab')
      .leftJoinAndSelect('req.doctor', 'doctor')
      .leftJoin(LabResultEntity, 'result', 'result.lab_request_id = req.id')
      .addSelect([
        'result.id',
        'result.resultsData',
        'result.pdfUrl',
        'result.interpretedAt',
        'result.hasCriticalValues',
        'result.createdAt',
      ])
      .where('req.patientId = :patientId', { patientId })
      .andWhere('req.status = :status', {
        status: lab_request_status.COMPLETED,
      })
      .orderBy('req.createdAt', 'DESC')
      .getMany();
  }
}
