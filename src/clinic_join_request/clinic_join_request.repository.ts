import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorContact } from './doctor-contact';
import { queryRows } from 'src/common/utils/query-rows';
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
      doctorCode: dto.doctorCode,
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
      relations: ['clinic', 'doctor', 'doctor.user', 'requestedBy', 'clinic.branches'],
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

  /** The doctor account behind an e-mail / phone number. */
  async findDoctorByContact(c: DoctorContact): Promise<{ doctorId: string; userId: string } | null> {
    if (!c.email && !c.phoneDigits) return null;
    const [row] = await this.repository.query(
      `SELECT d.id, d.user_id FROM "user" u JOIN doctor d ON d.user_id = u.id
        WHERE ($1::text IS NOT NULL AND lower(u.email) = $1)
           OR ($2::text IS NOT NULL AND right(regexp_replace(u."phoneNumber", '\\D', '', 'g'), 9) = $2)
        LIMIT 1`,
      [c.email, c.phoneDigits],
    );
    return row ? { doctorId: row.id, userId: row.user_id } : null;
  }

  /** Requests sent by a facility, or by one person. */
  async findSent(
    by: { clinicId: string } | { requestedById: string },
    status?: JoinRequestStatus,
  ): Promise<ClinicJoinRequestEntity[]> {
    return this.repository.find({
      where: { ...by, ...(status ? { status } : {}) },
      relations: ['clinic', 'clinic.branches', 'doctor', 'doctor.user', 'requestedBy'],
      order: { createdAt: 'DESC' },
      take: 200,
    });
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

  /** A pending request of this facility for this doctor on one of these branches. */
  async findExistingPendingRequest(
    clinicId: string,
    branchIds: string[],
    doctorId: string,
  ): Promise<ClinicJoinRequestEntity | null> {
    const requests = await this.repository.find({
      where: { clinicId, doctorId, status: JoinRequestStatus.PENDING },
    });
    return requests.find((r) => r.branchIds.some((id) => branchIds.includes(id))) ?? null;
  }

  /** Marks the invitation as sent again now. */
  async touch(id: string): Promise<void> {
    await this.repository.update(id, { updatedAt: new Date() });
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

  /** Links the pending requests written to this doctor's e-mail / phone before an account matched. */
  async linkPendingRequestsToDoctor(email: DoctorContact, phone: DoctorContact, doctorId: string): Promise<number> {
    const res = await this.repository.query(
      `UPDATE clinic_join_request SET doctor_id = $3
        WHERE doctor_id IS NULL AND status = 'PENDING'
          AND (($1::text IS NOT NULL AND lower("doctorCode") = $1)
            OR ($2::text IS NOT NULL AND "doctorCode" NOT LIKE '%@%'
                AND right(regexp_replace("doctorCode", '\\D', '', 'g'), 9) = $2))
        RETURNING id`,
      [email.email, phone.phoneDigits, doctorId],
    );
    return queryRows(res).length;
  }
}
