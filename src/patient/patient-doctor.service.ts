import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
import { PatientEntity } from './entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  CreatePatientDoctorDto,
  UpdatePatientDoctorDto,
} from './dto/patient-doctor.dto';
import { patientRepository } from './patient.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { UserRepository } from 'src/user/user.repository';

@Injectable()
export class PatientDoctorService {
  constructor(
    @InjectRepository(PatientDoctorEntity)
    private patientDoctorRepo: Repository<PatientDoctorEntity>,
    private readonly patientRepository: patientRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly userrepository: UserRepository,
  ) {}

  async create(dto: CreatePatientDoctorDto): Promise<PatientDoctorEntity> {
    const patient = await this.patientRepository.findPatientById(dto.patientId);
    if (!patient) {
      throw new NotFoundException('Patient not found');
    }
    const doctor = await this.doctorRepository.findOne(dto.doctorId);
    if (!doctor) {
      throw new NotFoundException('Doctor not found');
    }

    const whereClause: any = {
      patientId: dto.patientId,
      doctorId: dto.doctorId,
    };
    if (dto.branchId) {
      whereClause.branchId = dto.branchId;
    }
    const existing = await this.patientDoctorRepo.findOne({
      where: whereClause,
    });
    if (existing) {
      throw new ConflictException(
        'This patient-doctor relationship already exists',
      );
    }

    const newRelation = this.patientDoctorRepo.create({
      patientId: dto.patientId,
      doctorId: dto.doctorId,
      relationship: dto.relationship,
      branchId: dto.branchId,
      isActive: dto.isActive ?? true,
    });
    return this.patientDoctorRepo.save(newRelation);
  }

  /** Accepts a patient id or a user id; returns the patient id (or null). */
  async resolvePatientId(patientOrUserId: string): Promise<string | null> {
    const rows = await this.patientDoctorRepo.manager.query(
      `SELECT id FROM patient WHERE id = $1 OR user_id = $1 ORDER BY (id = $1) DESC LIMIT 1`,
      [patientOrUserId],
    );
    return rows?.[0]?.id ?? null;
  }

  /** Accepts a doctor id or the doctor's user id; returns the doctor id (or null). */
  async resolveDoctorId(doctorOrUserId: string): Promise<string | null> {
    const rows = await this.patientDoctorRepo.manager.query(
      `SELECT id FROM doctor WHERE id = $1 OR user_id = $1 ORDER BY (id = $1) DESC LIMIT 1`,
      [doctorOrUserId],
    );
    return rows?.[0]?.id ?? null;
  }

  async isDoctorUser(doctorId: string, userId?: string): Promise<boolean> {
    if (!userId) return false;
    const rows = await this.patientDoctorRepo.manager.query(
      `SELECT 1 FROM doctor WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [doctorId, userId],
    );
    return rows?.length > 0;
  }

  async findAllForPatient(patientId: string): Promise<PatientDoctorEntity[]> {
    return this.patientDoctorRepo.find({
      where: { patientId, isActive: true },
      relations: ['doctor', 'doctor.user'],
      order: { linkedAt: 'DESC' },
    });
  }

  async findAllForDoctor(doctorId: string): Promise<PatientDoctorEntity[]> {
    return this.patientDoctorRepo.find({
      where: { doctorId, isActive: true },
      relations: ['patient'],
      order: { linkedAt: 'DESC' },
    });
  }

  async findOne(id: string): Promise<PatientDoctorEntity> {
    const relation = await this.patientDoctorRepo.findOne({ where: { id } });
    if (!relation) {
      throw new NotFoundException('Patient-doctor relationship not found');
    }
    return relation;
  }

  async update(
    id: string,
    dto: UpdatePatientDoctorDto,
  ): Promise<PatientDoctorEntity> {
    const relation = await this.findOne(id);
    Object.assign(relation, dto);
    return this.patientDoctorRepo.save(relation);
  }

  async remove(id: string): Promise<void> {
    const relation = await this.findOne(id);
    await this.patientDoctorRepo.remove(relation);
  }
}
