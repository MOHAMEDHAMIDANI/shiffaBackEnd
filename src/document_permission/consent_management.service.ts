import { Injectable, NotFoundException } from '@nestjs/common';
import { RecordConsentDto } from './dto/record-consent.dto';
import { PatientConsentRepository } from './patient_consent.repository';
import { PatientConsentEntity } from './entity/patient_consent.entity';

@Injectable()
export class ConsentManagementService {
  constructor(
    private readonly patientConsentRepository: PatientConsentRepository,
  ) {}

  async recordConsent(params: RecordConsentDto): Promise<PatientConsentEntity> {
    return this.patientConsentRepository.createConsent({
      patientId: params.patientId,
      consentType: params.consentType,
      description: params.description,
      consentFormUrl: params.consentFormUrl,
      signatureData: params.signatureData,
      ipAddress: params.ipAddress,
      witnessedBy: params.witnessedBy,
      expiresAt: params.expiresAt ? new Date(params.expiresAt) : null,
      scope: params.scope,
    });
  }

  async verifyConsent(patientId: string, purpose: string): Promise<boolean> {
    const consents =
      await this.patientConsentRepository.findActiveConsents(patientId);
    return consents.some((consent) =>
      consent.scope?.allowedPurposes
        ? consent.scope.allowedPurposes.includes(purpose)
        : true,
    );
  }

  async revokeConsent(consentId: string, reason: string): Promise<void> {
    const consent = await this.patientConsentRepository.findById(consentId);
    if (!consent) {
      throw new NotFoundException(`Consent ${consentId} not found`);
    }

    await this.patientConsentRepository.updateConsent(consentId, {
      isActive: false,
      revokedAt: new Date(),
      revokeReason: reason,
    });
  }

  async getPatientConsents(patientId: string): Promise<PatientConsentEntity[]> {
    return this.patientConsentRepository.findActiveConsents(patientId);
  }
}
