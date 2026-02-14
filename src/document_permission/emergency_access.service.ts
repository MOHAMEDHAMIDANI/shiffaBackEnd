import { Injectable, NotFoundException } from '@nestjs/common';
import { nanoid } from 'nanoid';
import { EmergencyAccessDto } from './dto/emergency-access.dto';
import { EmergencyAccessRepository } from './emergency_access.repository';
import { EmergencyAccessEntity } from './entity/emergency_access.entity';

@Injectable()
export class EmergencyAccessService {
  constructor(private readonly emergencyAccessRepository: EmergencyAccessRepository) {}

  async initiateEmergencyAccess(
    params: EmergencyAccessDto,
  ): Promise<{ access: EmergencyAccessEntity; accessToken: string; expiresAt: Date }> {
    const accessToken = nanoid(32);
    const access = await this.emergencyAccessRepository.createAccess({
      documentId: params.documentIds[0],
      documentsAccessed: params.documentIds,
      patientId: params.patientId,
      accessedBy: params.accessedBy,
      justification: params.justification,
      emergencyType: params.emergencyType,
      ipAddress: params.ipAddress,
      location: params.location,
      witnessId: params.witnessId,
      durationMinutes: 60,
    });

    return {
      access,
      accessToken,
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    };
  }

  async reviewEmergencyAccess(
    accessId: string,
    reviewData: {
      reviewedBy: string;
      reviewStatus: EmergencyAccessEntity['reviewStatus'];
      reviewNotes?: string;
    },
  ): Promise<void> {
    const access = await this.emergencyAccessRepository.findById(accessId);
    if (!access) {
      throw new NotFoundException(`Emergency access ${accessId} not found`);
    }

    await this.emergencyAccessRepository.updateReview(accessId, {
      reviewedByCompliance: true,
      reviewedBy: reviewData.reviewedBy,
      reviewStatus: reviewData.reviewStatus,
      reviewNotes: reviewData.reviewNotes,
      reviewedAt: new Date(),
    });
  }

  async getPendingReviews(): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository.findPendingReviews();
  }
}
