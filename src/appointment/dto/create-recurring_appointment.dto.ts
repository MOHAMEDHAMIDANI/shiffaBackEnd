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
    branchId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsUUID()
    @IsNotEmpty()
    patternId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    appointmentType: string;

    @IsString()
    @IsNotEmpty()
    preferredStartTime: string;

    @IsString()
    @IsNotEmpty()
    preferredEndTime: string;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsDateString()
    @IsNotEmpty()
    startDate: Date;

    @IsDateString()
    @IsOptional()
    endDate?: Date;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}


