import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';
import { CreateDoctorAvailabilityDto } from './dto/create-doctor_availability.dto';
import { UpdateDoctorAvailabilityDto } from './dto/update-doctor_availability.dto';

@Injectable()
export class DoctorAvailabilityRepository {
  constructor(
    @InjectRepository(DoctorAvailabilityEntity)
    private readonly repository: Repository<DoctorAvailabilityEntity>,
  ) {}

  async create(
    payload: CreateDoctorAvailabilityDto,
  ): Promise<DoctorAvailabilityEntity> {
    const entity = this.repository.create({
      doctorId: payload.doctorId,
      clinicId: payload.clinicId ?? null,
      branchId: payload.branchId ?? null,
      dayOfWeek: payload.dayOfWeek,
      startTime: payload.startTime,
      endTime: payload.endTime,
      isAvailable: payload.isAvailable ?? true,
      slotDuration: payload.slotDuration ?? '30 minutes',
      maxPatientsPerSlot: payload.maxPatientsPerSlot ?? 1,
      breakStartTime: payload.breakStartTime ?? null,
      breakEndTime: payload.breakEndTime ?? null,
    });

    return this.repository.save(entity);
  }

  async findAll(): Promise<DoctorAvailabilityEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async findById(id: string): Promise<DoctorAvailabilityEntity> {
    const availability = await this.repository.findOne({ where: { id } });
    if (!availability) {
      throw new NotFoundException('Doctor availability not found');
    }
    return availability;
  }

  async update(
    id: string,
    payload: UpdateDoctorAvailabilityDto,
    existing?: DoctorAvailabilityEntity,
  ): Promise<DoctorAvailabilityEntity> {
    const availability = existing ?? (await this.findById(id));

    if (payload.doctorId !== undefined) {
      availability.doctorId = payload.doctorId;
    }
    if (payload.clinicId !== undefined) {
      availability.clinicId = payload.clinicId;
    }
    if (payload.branchId !== undefined) {
      availability.branchId = payload.branchId;
    }
    if (payload.dayOfWeek !== undefined) {
      availability.dayOfWeek = payload.dayOfWeek;
    }
    if (payload.startTime !== undefined) {
      availability.startTime = payload.startTime;
    }
    if (payload.endTime !== undefined) {
      availability.endTime = payload.endTime;
    }
    if (payload.isAvailable !== undefined) {
      availability.isAvailable = payload.isAvailable;
    }
    if (payload.slotDuration !== undefined) {
      const val = String(payload.slotDuration);
      availability.slotDuration = val.includes('[object Object]')
        ? '30 minutes'
        : payload.slotDuration;
    }
    if (payload.maxPatientsPerSlot !== undefined) {
      availability.maxPatientsPerSlot = payload.maxPatientsPerSlot;
    }
    if (payload.breakStartTime !== undefined) {
      availability.breakStartTime = payload.breakStartTime;
    }
    if (payload.breakEndTime !== undefined) {
      availability.breakEndTime = payload.breakEndTime;
    }

    return this.repository.save(availability);
  }

  async remove(id: string): Promise<void> {
    const result = await this.repository.delete(id);
    if (!result.affected) {
      throw new NotFoundException('Doctor availability not found');
    }
  }

  async findSchedulesForDoctor(
    doctorId: string,
    clinicId?: string,
    branchId?: string,
  ): Promise<DoctorAvailabilityEntity[]> {
    const where: Partial<DoctorAvailabilityEntity> = { doctorId };
    if (clinicId) {
      where.clinicId = clinicId;
    }
    if (branchId) {
      where.branchId = branchId;
    }

    return this.repository.find({
      where: where,
      order: { dayOfWeek: 'ASC', startTime: 'ASC' },
    });
  }

  async findByBranchId(branchId: string): Promise<DoctorAvailabilityEntity[]> {
    return this.repository.find({
      where: { branchId },
      order: { dayOfWeek: 'ASC', startTime: 'ASC' },
    });
  }

  async findByClinicId(clinicId: string): Promise<DoctorAvailabilityEntity[]> {
    return this.repository.find({
      where: { clinicId },
      order: { dayOfWeek: 'ASC', startTime: 'ASC' },
    });
  }
}
