import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicApplication } from './entity/clinic_application.entity';
import { CreateClinicApplicationDto } from './dto/create-clinic-application.dto';
import { UpdateClinicApplicationDto } from './dto/update-clinic-application.dto';

@Injectable()
export class ClinicApplicationService {
  constructor(
    @InjectRepository(ClinicApplication)
    private readonly applicationRepository: Repository<ClinicApplication>,
  ) {}

  async createApplication(
    dto: CreateClinicApplicationDto,
  ): Promise<ClinicApplication> {
    try {
      const payload: Partial<ClinicApplication> = {
        clinicName: dto.clinicName,
        licenseNumber: dto.licenseNumber,
        address: dto.address,
        phone: dto.phone,
        email: dto.email,
        message: dto.message,
      };

      if (dto.subscription) {
        const sub = dto.subscription;
        if (
          sub.duration?.id ||
          sub.duration?.label ||
          typeof sub.duration === 'string'
        ) {
          payload.subscriptionDuration =
            sub.duration?.id || sub.duration?.label || String(sub.duration);
        }
        if (typeof sub.doctors === 'number') {
          payload.doctorsCount = sub.doctors;
        }
        if (typeof sub.branches === 'number') {
          payload.branchesCount = sub.branches;
        }
        if (typeof sub.staff === 'number') {
          payload.staffCount = sub.staff;
        }
        if (typeof sub.facilityType === 'string') {
          payload.facilityType = sub.facilityType.slice(0, 30);
        }
        if (Array.isArray(sub.departments)) {
          payload.departments = sub.departments
            .filter((d: any) => d && typeof d.type === 'string')
            .map((d: any) => ({
              type: String(d.type).slice(0, 30),
              monthlyPrice: typeof d.monthlyPrice === 'number' ? d.monthlyPrice : null,
            }));
        }
        if (Array.isArray(sub.addons)) {
          payload.selectedAddons = sub.addons.map((a: any) =>
            typeof a === 'string' ? a : a.id || a.name,
          );
        }
        if (typeof sub.monthlyPrice === 'number') {
          payload.monthlyPrice = sub.monthlyPrice;
        }
        if (
          typeof sub.totalForPeriod === 'number' ||
          typeof sub.totalPrice === 'number'
        ) {
          payload.totalPrice = sub.totalForPeriod ?? sub.totalPrice;
        }
      }

      delete (payload as any).subscription;

      const application = this.applicationRepository.create(payload);
      return await this.applicationRepository.save(application);
    } catch (error) {
      console.error('Error creating clinic application:', error);
      throw new InternalServerErrorException('Failed to submit application');
    }
  }

  async updateApplicationStatus(
    id: number,
    dto: UpdateClinicApplicationDto,
  ): Promise<ClinicApplication> {
    const application = await this.applicationRepository.findOne({
      where: { id: id as any },
    });
    if (!application) {
      throw new NotFoundException(`Clinic application with ID ${id} not found`);
    }

    Object.assign(application, dto);
    return await this.applicationRepository.save(application);
  }
}
