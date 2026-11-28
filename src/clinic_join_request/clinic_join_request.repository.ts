import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import {
  ClinicJoinRequestEntity,
  JoinRequestStatus,
} from './entity/clinic_join_request.entity';
import { CreateClinicJoinRequestDto } from './dto/create-clinic-join-request.dto';

@Injectable()
export class ClinicJoinRequestRepository {
  constructor(
    @InjectRepository(ClinicJoinRequestEntity)
    private readonly repository: Repository<ClinicJoinRequestEntity>,
  ) {}

  /** Raw read-only query (ownership checks that span several tables). */
  query(sql: string, params: any[]): Promise<any[]> {
    return this.repository.query(sql, params);
  }

  async create(
    dto: CreateClinicJoinRequestDto,
    requestedById: string,
    doctorId?: string,
  ): Promise<ClinicJoinRequestEntity> {
    const request = this.repository.create({
      clinicId: dto.clinicId,
      branchIds: dto.branchIds,
      doctorCode: dto.doctorCode.toLowerCase().trim(),
      doctorId,
      message: dto.message,
      proposedFee: dto.proposedFee,
      proposedAssociationType: dto.proposedAssociationType || 'PART_TIME',
      requestedById,
      status: JoinRequestStatus.PENDING,
    });
    return this.repository.save(request);
  }

  async findById(id: string): Promise<ClinicJoinRequestEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: ['clinic', 'doctor', 'requestedBy', 'clinic.branches'],
    });
  }

  async findByIdWithBranches(
    id: string,
  ): Promise<ClinicJoinRequestEntity | null> {
    return this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.clinic', 'clinic')
      .leftJoinAndSelect('clinic.branches', 'branches')
      .leftJoinAndSelect('request.doctor', 'doctor')
      .leftJoinAndSelect('request.requestedBy', 'requestedBy')
      .where('request.id = :id', { id })
      .getOne();
  }

  // Find requests sent by a clinic owner
  async findByRequesterId(
    requestedById: string,
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    const query = this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.clinic', 'clinic')
      .leftJoinAndSelect('request.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'doctorUser')
      .where('request.requestedById = :requestedById', { requestedById });

    if (status) {
      query.andWhere('request.status = :status', { status });
    }

    return query.orderBy('request.createdAt', 'DESC').getMany();
  }

  // Find requests for a doctor by doctorId
  async findByDoctorId(
    doctorId: string,
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    const query = this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.clinic', 'clinic')
      .leftJoinAndSelect('clinic.branches', 'branches')
      .leftJoinAndSelect('request.requestedBy', 'requestedBy')
      .where('request.doctorId = :doctorId', { doctorId });

    if (status) {
      query.andWhere('request.status = :status', { status });
    }

    return query.orderBy('request.createdAt', 'DESC').getMany();
  }

  // Find requests by doctor code (email or phone) - for unresolved requests
  async findByDoctorCode(
    doctorCode: string,
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    const normalizedCode = doctorCode.toLowerCase().trim();
    const query = this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.clinic', 'clinic')
      .leftJoinAndSelect('clinic.branches', 'branches')
      .leftJoinAndSelect('request.requestedBy', 'requestedBy')
      .where('request.doctorCode = :doctorCode', {
        doctorCode: normalizedCode,
      });

    if (status) {
      query.andWhere('request.status = :status', { status });
    }

    return query.orderBy('request.createdAt', 'DESC').getMany();
  }

  // Check if a pending request already exists for same clinic + branches + doctor
  async findExistingPendingRequest(
    clinicId: string,
    branchIds: string[],
    doctorCode: string,
  ): Promise<ClinicJoinRequestEntity | null> {
    const normalizedCode = doctorCode.toLowerCase().trim();

    // Find pending requests for same clinic and doctor code
    const requests = await this.repository.find({
      where: {
        clinicId,
        doctorCode: normalizedCode,
        status: JoinRequestStatus.PENDING,
      },
    });

    // Check if any request has overlapping branches
    for (const request of requests) {
      const overlap = request.branchIds.some((id) => branchIds.includes(id));
      if (overlap) {
        return request;
      }
    }

    return null;
  }

  async updateStatus(
    id: string,
    status: JoinRequestStatus,
    rejectionReason?: string,
  ): Promise<ClinicJoinRequestEntity> {
    await this.repository.update(id, {
      status,
      rejectionReason,
      respondedAt: new Date(),
    });
    return this.findById(id);
  }

  async linkDoctor(id: string, doctorId: string): Promise<void> {
    await this.repository.update(id, { doctorId });
  }

  async cancel(id: string): Promise<void> {
    await this.repository.update(id, { status: JoinRequestStatus.CANCELLED });
  }

  // Link pending requests to a doctor when they register/login
  async linkPendingRequestsToDoctor(
    doctorCode: string,
    doctorId: string,
  ): Promise<number> {
    const normalizedCode = doctorCode.toLowerCase().trim();
    const result = await this.repository.update(
      {
        doctorCode: normalizedCode,
        doctorId: null as any,
        status: JoinRequestStatus.PENDING,
      },
      { doctorId },
    );
    return result.affected || 0;
  }
}
