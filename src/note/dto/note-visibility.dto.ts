import { IsBoolean, IsNotEmpty, IsUUID } from 'class-validator';

/**
 * DTO for managing note visibility to patients
 */
export class UpdateNoteVisibilityDto {
  @IsBoolean()
  @IsNotEmpty()
  isVisibleToPatient: boolean;
}

/**
 * DTO for acknowledging a note by patient
 */
export class AcknowledgeNoteDto {
  @IsBoolean()
  @IsNotEmpty()
  isPatientAcknowledged: boolean;
}
