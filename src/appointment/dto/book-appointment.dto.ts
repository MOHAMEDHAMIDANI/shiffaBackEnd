import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';

export class BookAppointmentDto {
  @IsNotEmpty()
  clinicId: string;
  @IsNotEmpty()
  doctorId: string;
  @IsNotEmpty()
  @IsDateString()
  date: Date;
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, {
    message: 'startTime must be in HH:mm or HH:mm:ss format',
  })
  @IsNotEmpty()
  startTime: string;
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)(:[0-5]\d)?$/, {
    message: 'endTime must be in HH:mm or HH:mm:ss format',
  })
  @IsNotEmpty()
  endTime: string;

  @IsOptional()
  @IsUUID()
  patientId?: string;
}
