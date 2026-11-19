import { IsNotEmpty, IsOptional, IsString, IsUUID } from 'class-validator';

export class BookAppointmentDto {
  @IsNotEmpty()
  @IsString()
  slotId: string;

  // When staff (doctor/clinic owner/admin) books for a patient without an account
  @IsOptional()
  @IsString()
  bookForGuestName?: string;

  @IsOptional()
  @IsString()
  bookForGuestPhone?: string;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  patientUserId?: string;

  @IsOptional()
  @IsString()
  appointmentType?: string;

  /** Staff booking for a patient already in the facility (picked from search). */
  @IsOptional()
  @IsUUID()
  bookForPatientId?: string;

  /** Staff booking for a new patient: birth date helps telling apart people sharing a phone. */
  @IsOptional()
  @IsString()
  bookForGuestBirthDate?: string;
}
