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

  async findAllForPatient(patientId: string): Promise<PatientDoctorEntity[]> {
    const patient = await this.userrepository.findOneById(patientId);
    return this.patientDoctorRepo.find({
      where: { patientId: patient.id },
      relations: ['doctor'],
    });
  }

  async findAllForDoctor(doctorId: string): Promise<PatientDoctorEntity[]> {
    const doctor = await this.userrepository.findOneById(doctorId);
    return this.patientDoctorRepo.find({
      where: { doctorId: doctor.id },
      relations: ['patient'],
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
