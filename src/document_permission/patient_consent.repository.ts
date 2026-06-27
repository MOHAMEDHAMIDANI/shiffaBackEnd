import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PatientConsentEntity } from './entity/patient_consent.entity';

@Injectable()
export class PatientConsentRepository {
  constructor(
    @InjectRepository(PatientConsentEntity)
    private readonly patientConsentRepository: Repository<PatientConsentEntity>,
  ) {}

  async createConsent(
    payload: Partial<PatientConsentEntity>,
  ): Promise<PatientConsentEntity> {
    const consent = this.patientConsentRepository.create(payload);
    return this.patientConsentRepository.save(consent);
  }

  async findActiveConsents(patientId: string): Promise<PatientConsentEntity[]> {
    return this.patientConsentRepository.find({
      where: { patientId, isActive: true },
      order: { givenAt: 'DESC' },
    });
  }

  async findById(consentId: string): Promise<PatientConsentEntity | null> {
    return this.patientConsentRepository.findOne({
      where: { id: consentId },
    });
  }

  async updateConsent(
    consentId: string,
    payload: Partial<PatientConsentEntity>,
  ): Promise<void> {
    await this.patientConsentRepository.update({ id: consentId }, payload);
  }
}
