import {
  Injectable,
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { ClinicApplication } from './entity/clinic_application.entity';
import { CreateClinicApplicationDto } from './dto/create-clinic-application.dto';
import { UpdateClinicApplicationDto } from './dto/update-clinic-application.dto';

@Injectable()
export class ClinicApplicationService {
  constructor(
    @InjectRepository(ClinicApplication)
    private readonly applicationRepository: Repository<ClinicApplication>,
    private readonly events: EventEmitter2,
  ) {}

  async createApplication(
    dto: CreateClinicApplicationDto,
  ): Promise<ClinicApplication> {
    // The owner's account is created from these on approval: e-mail (sign-in codes) and phone.
    const ownerEmail = (dto.ownerEmail || dto.email || '').trim().toLowerCase();
    const ownerPhone = dto.ownerPhone || dto.phone || '';
    if (!ownerEmail) throw new BadRequestException("The owner's e-mail is required");
    if (!ownerPhone) throw new BadRequestException("The owner's phone number is required");
    try {
      const payload: Partial<ClinicApplication> = {
        clinicName: dto.clinicName,
        licenseNumber: dto.licenseNumber,
        address: dto.address,
        phone: dto.phone || null,
        email: dto.email?.trim().toLowerCase() || null,
        message: dto.message,
        ownerFirstName: dto.ownerFirstName.trim(),
        ownerLastName: dto.ownerLastName.trim(),
        ownerPhone,
        ownerEmail,
        wilaya: dto.wilaya?.trim() || null,
        latitude: typeof dto.latitude === 'number' ? dto.latitude : null,
        longitude: typeof dto.longitude === 'number' ? dto.longitude : null,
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
      const saved = await this.applicationRepository.save(application);
      this.events.emit('admin.alert', {
        kind: 'application_submitted',
        context: { clinicName: saved.clinicName },
      });
      return saved;
    } catch (error) {
      console.error('Error creating clinic application:', error);
      throw new InternalServerErrorException('Failed to submit application');
    }
  }

  async updateApplicationStatus(
    id: string,
    dto: UpdateClinicApplicationDto,
  ): Promise<ClinicApplication> {
    const application = await this.applicationRepository.findOne({
      where: { id },
    });
    if (!application) {
      throw new NotFoundException(`Clinic application with ID ${id} not found`);
    }

    Object.assign(application, dto);
    return await this.applicationRepository.save(application);
  }
}
