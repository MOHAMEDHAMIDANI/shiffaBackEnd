import {
  Injectable,
  BadRequestException,
  ConflictException,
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
    await this.refuseDuplicate(dto, ownerEmail, ownerPhone);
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

  /**
   * The same request sent twice (double click, sent again a day later…): a request still
   * waiting from the same owner (e-mail or phone) for the same facility (licence number,
   * or same name and type) → "we already received your request". A facility already
   * approved with that licence number and type → "it is registered: sign in".
   * The same owner may still ask for another facility.
   */
  private async refuseDuplicate(dto: CreateClinicApplicationDto, ownerEmail: string, ownerPhone: string) {
    const facilityType = typeof dto.subscription?.facilityType === 'string' ? dto.subscription.facilityType.slice(0, 30) : null;
    const name = (dto.clinicName ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
    const licence = (dto.licenseNumber ?? '').trim().toLowerCase();
    const phoneDigits = String(ownerPhone).replace(/\D/g, '').slice(-9);
    const rows: Array<{ status: string; createdAt: Date }> = await this.applicationRepository.query(
      `SELECT status, "createdAt" FROM clinic_applications
        WHERE status IN ('PENDING', 'APPROVED')
          AND (
            (LOWER(TRIM("licenseNumber")) = $1 AND $1 <> '' AND ($4::text IS NULL OR "facilityType" IS NULL OR "facilityType" = $4))
            OR (
              (LOWER(owner_email) = $2 OR RIGHT(regexp_replace(COALESCE(owner_phone, ''), '[^0-9]', '', 'g'), 9) = $3)
              AND status = 'PENDING'
              AND (regexp_replace(LOWER(TRIM("clinicName")), '[[:space:]]+', ' ', 'g') = $5
                   OR ($4::text IS NOT NULL AND "facilityType" = $4))
            )
          )
        ORDER BY (status = 'APPROVED') DESC, "createdAt" DESC
        LIMIT 1`,
      [licence, ownerEmail, phoneDigits || '-', facilityType, name],
    );
    const hit = rows[0];
    if (!hit) return;
    if (hit.status === 'APPROVED') {
      throw new ConflictException({
        code: 'FACILITY_ALREADY_REGISTERED',
        message: 'This facility is already registered on Shiffa: sign in with the owner account.',
      });
    }
    throw new ConflictException({
      code: 'APPLICATION_ALREADY_RECEIVED',
      message: 'We already received your request; our team will contact you.',
      submittedAt: hit.createdAt,
    });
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
