import { Repository } from 'typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';
import { UpdateDoctorAvailabilityDto } from './dto/update-doctor_availability.dto';
import { CreateDoctorAvailabilityDto } from './dto/create-doctor_availability.dto';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';

@Injectable()
export class DoctorAvailabilityRepository {
    constructor(
        @InjectRepository(DoctorAvailabilityEntity)
        private readonly doctorAvailabilityRepository: Repository<DoctorAvailabilityEntity>,
    ) { }
    async getDoctorAvailability(doctor_id: string, clinic_id: string) {
        const doctor = await this.doctorAvailabilityRepository.findOne({
            where: {
                clinicId: clinic_id,
                doctorId: doctor_id
            }
        })
        return doctor;
    }
    async updateDoctorAvailability(id: string, doctor_id: string, clinic_id: string, updateDoctorAvailabilityDto: UpdateDoctorAvailabilityDto): Promise<DoctorAvailabilityEntity> {
        updateDoctorAvailabilityDto.schedule.forEach(async (daySchedule) => {
            const existing = await this.doctorAvailabilityRepository.findOne({
                where: {
                    clinicId: clinic_id,
                    doctorId: doctor_id,
                    dayOfWeek: daySchedule.dayOfWeek,
                }
            });
            if (existing) {
                Object.assign(existing, {
                    startTime: daySchedule.startTime,
                    endTime: daySchedule.endTime,
                    isAvailable: daySchedule.isAvailable,
                    slotDuration: updateDoctorAvailabilityDto.slotDuration,
                    maxPatientsPerSlot: updateDoctorAvailabilityDto.maxPatientsPerSlot,
                    breakStartTime: daySchedule.breakStarts,
                    breakEndTime: daySchedule.breakEnds,
                });
                await this.doctorAvailabilityRepository.save(existing);
            }
        });
        return this.getDoctorAvailability(doctor_id, clinic_id);
    }
    async createDoctorAvailability(doctorAvailabilityData: CreateDoctorAvailabilityDto): Promise<DoctorAvailabilityEntity> {
        const { clinicId, doctorId, schedule, slotDuration, maxPatientsPerSlot } = doctorAvailabilityData;
        schedule.forEach(async (daySchedule) => {
            const doctorAvailability = this.doctorAvailabilityRepository.create({
                clinicId,
                doctorId,
                dayOfWeek: daySchedule.dayOfWeek,
                startTime: daySchedule.startTime,
                endTime: daySchedule.endTime,
                isAvailable: daySchedule.isAvailable,
                slotDuration,
                maxPatientsPerSlot,
                breakStartTime: daySchedule.breakStarts,
                breakEndTime: daySchedule.breakEnds,
            });
            await this.doctorAvailabilityRepository.save(doctorAvailability);
        });
        return this.getDoctorAvailability(doctorId, clinicId);
    }
    async deleteDoctorAvailability(doctor_id: string, clinic_id: string): Promise<void> {
        await this.doctorAvailabilityRepository.delete({
            clinicId: clinic_id,
            doctorId: doctor_id
        });
    }
    async findAllDoctorAvailabilityPerClinic(clinic_id: string, isAvailable: boolean = false): Promise<DoctorAvailabilityEntity[]> {
        if (isAvailable === false) {
            return this.doctorAvailabilityRepository.find({ where: { clinicId: clinic_id }, order: { createdAt: 'DESC' } });
        }
        return this.doctorAvailabilityRepository.find({ where: { clinicId: clinic_id, isAvailable: isAvailable }, order: { createdAt: 'DESC' } });
    }
    async isDOctorAvailableInClinicAtDay(doctor_id: string, clinic_id: string, day: Date,): Promise<boolean> {
        const dayOfWeek = day.getUTCDay();
        const availability = await this.doctorAvailabilityRepository.findOne({
            where: {
                doctorId: doctor_id,
                clinicId: clinic_id,
                dayOfWeek: dayOfWeek,
                isAvailable: true,
            },
        });
        return !!availability;
    }
}
