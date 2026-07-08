import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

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
}
