import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class CreateDoctorAvailabilityDto {
    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsUUID()
    @IsOptional()
    clinicId?: string;

    @IsInt()
    @Min(0)
    @Max(6)
    dayOfWeek: number;

    @IsString()
    @IsNotEmpty()
    startTime: string; // HH:mm:ss

    @IsString()
    @IsNotEmpty()
    endTime: string; // HH:mm:ss

    @IsBoolean()
    @IsOptional()
    isAvailable?: boolean;

    @IsString()
    @IsOptional()
    slotDuration?: string;

    @IsInt()
    @IsOptional()
    maxPatientsPerSlot?: number;

    @IsOptional()
    breaks?: any;
}


