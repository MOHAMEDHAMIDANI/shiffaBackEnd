import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Min } from 'class-validator';

export class CreateAppointmentDayDto {
    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsDateString()
    @IsNotEmpty()
    date: string;

    @IsString()
    @IsNotEmpty()
    startTime: string; // HH:mm:ss

    @IsString()
    @IsNotEmpty()
    endTime: string; // HH:mm:ss

    @IsString()
    @IsOptional()
    slotDuration?: string; // e.g., '30 minutes'

    @IsInt()
    @IsOptional()
    @Min(1)
    maxPatientsPerSlot?: number;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;

    @IsOptional()
    breaks?: any;
}


