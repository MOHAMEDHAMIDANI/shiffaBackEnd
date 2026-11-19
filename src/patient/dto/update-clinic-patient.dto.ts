import { OmitType, PartialType } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { CreatePatientDto } from './create-patient.dto';

/**
 * HTTP body for PUT /patient/:id.
 *
 * - `userId` / `clinicId` are not updatable here (clinicId isn't even a
 *   column — sending it used to crash the TypeORM update with a 500).
 * - Identity fields (see IDENTITY_FIELDS) may only be edited on patients
 *   WITHOUT an account; for account-owned patients the patient manages them.
 */
export class UpdateClinicPatientDto extends PartialType(
  OmitType(CreatePatientDto, ['userId', 'clinicId', 'termsAcceptedAt', 'dataConsentExpiresAt', 'documentConsent'] as const),
) {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  civilId?: string;
}

export const IDENTITY_FIELDS: (keyof UpdateClinicPatientDto)[] = [
  'firstName',
  'lastName',
  'phoneNumber',
  'dateOfBirth',
  'gender',
  'civilId',
  'address',
  'wilaya',
];
