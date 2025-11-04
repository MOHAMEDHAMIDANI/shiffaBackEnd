import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateRecurringAppointmentDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsUUID()
    @IsNotEmpty()
    patternId: string;

    @IsString()
    @IsNotEmpty()
    startTime: string; // HH:mm:ss

    @IsString()
    @IsNotEmpty()
    endTime: string; // HH:mm:ss

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    appointmentType: string;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsDateString()
    @IsNotEmpty()
    startDate: string;

    @IsDateString()
    @IsOptional()
    endDate?: string;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}


