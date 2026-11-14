import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThanOrEqual, Repository } from 'typeorm';
import { PrescriptionEntity } from './entity/prescription.entity';
import { prescription_status } from 'src/common/enum/all.enum';
import { FilterPrescriptionDto } from './dto/filter-prescription.dto';

@Injectable()
export class PrescriptionRepository {
  constructor(
    @InjectRepository(PrescriptionEntity)
    private readonly repository: Repository<PrescriptionEntity>,
  ) {}

  async create(data: Partial<PrescriptionEntity>): Promise<PrescriptionEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async findOne(id: string): Promise<PrescriptionEntity> {
    const found = await this.repository.findOne({
      where: { id },
      relations: [
        'items',
        'user',
        'patient',
        'doctor',
        'doctor.user',
        'clinic',
        'queueTicket',
        'queueTicket.queueSession',
        'queueTicket.queueSession.branch',
        'appointment',
        'appointment.slot',
      ],
    });
    if (!found) throw new NotFoundException('Prescription not found');
    return found;
  }

  async remove(id: string): Promise<void> {
    const manager = this.repository.manager;
    await manager
      .query(`DELETE FROM "prescription_item" WHERE "prescription_id" = $1`, [
        id,
      ])
      .catch(() => null);
    await manager
      .query(
        `DELETE FROM "prescription_history" WHERE "prescription_id" = $1`,
        [id],
      )
      .catch(() => null);
    await this.repository.delete(id);
  }

  async findByPatient(
    patientOrUserId: string,
    filters?: FilterPrescriptionDto,
  ): Promise<{ data: PrescriptionEntity[]; total: number }> {
    let customWhere =
      '(prescription.patientId = :id OR prescription.userId = :id)';
    const params: any = { id: patientOrUserId };

    // Attempt to find patient to see if they have a userId.
    // We use a try-catch or .catch to handle the case where patientOrUserId is actually a userId.
    const patient = (await this.repository.manager
      .findOne('PatientEntity', { where: { id: patientOrUserId } })
      .catch(() => null)) as any;

    if (patient && patient.userId) {
      customWhere =
        '(prescription.patientId = :id OR prescription.userId = :userId OR prescription.userId = :id)';
      params.userId = patient.userId;
    }

    return this.findWithFilters({ customWhere, params }, filters);
  }

  async findByDoctor(
    doctorId: string,
    filters?: FilterPrescriptionDto,
  ): Promise<{ data: PrescriptionEntity[]; total: number }> {
    return this.findWithFilters({ doctorId }, filters);
  }

  async findByClinic(
    clinicId: string,
    filters?: FilterPrescriptionDto,
  ): Promise<{ data: PrescriptionEntity[]; total: number }> {
    return this.findWithFilters({ clinicId }, filters);
  }

  async findByAppointment(
    appointmentId: string,
  ): Promise<PrescriptionEntity | null> {
    return this.repository.findOne({
      where: { appointmentId },
      relations: [
        'items',
        'user',
        'patient',
        'doctor',
        'doctor.user',
        'clinic',
        'queueTicket',
        'queueTicket.queueSession',
        'queueTicket.queueSession.branch',
        'appointment',
        'appointment.slot',
      ],
    });
  }

  async findByTicket(
    queueTicketId: string,
  ): Promise<PrescriptionEntity | null> {
    return this.repository.findOne({
      where: { queueTicketId },
      relations: [
        'items',
        'user',
        'patient',
        'doctor',
        'doctor.user',
        'clinic',
        'queueTicket',
        'queueTicket.queueSession',
        'queueTicket.queueSession.branch',
        'appointment',
        'appointment.slot',
      ],
    });
  }

  async save(entity: PrescriptionEntity): Promise<PrescriptionEntity> {
    return this.repository.save(entity);
  }

  /**
   * Migrate prescriptions created for a no-account patient to a newly linked user.
   * Sets userId on all prescriptions where patientId matches and userId is still null.
   * Called during patient → account migration so the patient can see their prescriptions
   * via GET /prescription/my-prescriptions.
   */
  async migratePrescriptionsToUser(
    patientId: string,
    userId: string,
  ): Promise<number> {
    const result = await this.repository.update(
      { patientId, userId: null as any },
      { userId },
    );
    return result.affected || 0;
  }

  async findExpired(): Promise<PrescriptionEntity[]> {
    return this.repository.find({
      where: {
        status: prescription_status.ACTIVE,
        expiryDate: LessThanOrEqual(new Date()),
      },
    });
  }

  private async findWithFilters(
    baseWhere:
      | Record<string, any>
      | { customWhere: string; params: Record<string, any> },
    filters?: FilterPrescriptionDto,
  ): Promise<{ data: PrescriptionEntity[]; total: number }> {
    const qb = this.repository
      .createQueryBuilder('prescription')
      .leftJoinAndSelect('prescription.items', 'items')
      .leftJoinAndSelect('prescription.user', 'user')
      .leftJoinAndSelect('prescription.patient', 'patient')
      .leftJoinAndSelect('prescription.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'docUser')
      .leftJoinAndSelect('prescription.clinic', 'clinic')
      .leftJoinAndSelect('prescription.queueTicket', 'queueTicket')
      .leftJoinAndSelect('prescription.appointment', 'appointment');

    if ('customWhere' in baseWhere) {
      qb.andWhere(baseWhere.customWhere, baseWhere.params);
    } else {
      Object.entries(baseWhere).forEach(([key, value]) => {
        qb.andWhere(`prescription.${key} = :${key}`, { [key]: value });
      });
    }

    if (filters?.status) {
      qb.andWhere('prescription.status = :status', { status: filters.status });
    }
    if (filters?.clinicId) {
      qb.andWhere('prescription.clinicId = :clinicId', {
        clinicId: filters.clinicId,
      });
    }
    if (filters?.branchId) {
      qb.andWhere('prescription.branchId = :branchId', {
        branchId: filters.branchId,
      });
    }
    if (filters?.doctorId) {
      qb.andWhere('prescription.doctorId = :doctorId', {
        doctorId: filters.doctorId,
      });
    }
    if (filters?.visitId) {
      qb.andWhere('prescription.visitId = :visitId', {
        visitId: filters.visitId,
      });
    }
    if (filters?.startDate) {
      qb.andWhere('prescription.prescriptionDate >= :startDate', {
        startDate: filters.startDate,
      });
    }
    if (filters?.endDate) {
      qb.andWhere('prescription.prescriptionDate <= :endDate', {
        endDate: filters.endDate,
      });
    }

    qb.orderBy('prescription.createdAt', 'DESC');

    const page = filters?.page ?? 1;
    const limit = filters?.limit ?? 20;
    qb.skip((page - 1) * limit).take(limit);

    const [data, total] = await qb.getManyAndCount();
    return { data, total };
  }
}
