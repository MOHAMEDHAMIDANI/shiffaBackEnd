import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Max, Min, ValidateNested, IsArray } from 'class-validator';
import { Type } from 'class-transformer';

class DayScheduleDto {
    @IsInt()
    @Min(0)
    @Max(6)
    dayOfWeek: number;

    @IsString()
    @IsNotEmpty()
    startTime: string;

    @IsString()
    @IsNotEmpty()
    endTime: string;

    @IsString()
    @IsNotEmpty()
    breakStarts: string;

    @IsString()
    @IsNotEmpty()
    breakEnds: string;

    @IsBoolean()
    isAvailable: boolean;
}

export class CreateDoctorAvailabilityDto {
    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsUUID()
    @IsOptional()
    clinicId?: string;

    @IsArray()
    @ValidateNested({ each: true })
    @Type(() => DayScheduleDto)
    schedule: DayScheduleDto[];

    @IsString()
    @IsOptional()
    slotDuration?: string;

    @IsInt()
    @IsOptional()
    maxPatientsPerSlot?: number;
}