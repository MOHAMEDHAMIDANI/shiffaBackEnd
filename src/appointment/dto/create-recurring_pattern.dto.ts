import { IsArray, IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min, IsUUID } from 'class-validator';
import { frequency_type } from 'src/common/enum/all.enum';

export class CreateRecurringPatternDto {
    @IsEnum(frequency_type)
    @IsOptional()
    frequency?: frequency_type;
    
    @IsInt()
    @IsOptional()
    @Min(1)
    interval?: number;

    @IsInt()
    @IsOptional()
    count?: number;

    @IsDateString()
    @IsOptional()
    untilDate?: string;

    @IsArray()
    @IsOptional()
    daysOfWeek?: number[];

    @IsInt()
    @IsOptional()
    dayOfMonth?: number;

    @IsUUID()
    @IsOptional()
    clinicId?: string;

    @IsUUID()
    @IsOptional()
    branchId?: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    timezone: string;

    @IsString()
    @IsNotEmpty()
    preferredStartTime: string;

    @IsString()
    @IsNotEmpty()
    preferredEndTime: string;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;

    @IsDateString()
    @IsOptional()
    startDate?: Date;

    @IsDateString()
    @IsOptional()
    endDate?: Date;

    @IsUUID()
    @IsOptional()
    patientId?: string;

    @IsString()
    @IsOptional()
    nom?: string;

    @IsString()
    @IsOptional()
    prenom?: string;

    @IsString()
    @IsOptional()
    phone?: string;

    @IsString()
    @IsOptional()
    type?: string;

    @IsString()
    @IsOptional()
    reason?: string;

    @IsUUID()
    @IsOptional()
    doctorId?: string;

    /** When booking from a calendar slot, book this slot as the first occurrence immediately. */
    @IsUUID()
    @IsOptional()
    slotId?: string;
}


