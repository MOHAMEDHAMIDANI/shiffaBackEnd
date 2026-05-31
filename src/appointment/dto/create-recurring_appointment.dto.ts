import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateRecurringAppointmentDto {
    @IsUUID()
    @IsOptional()
    userId?: string;

    @IsString()
    @IsOptional()
    guestName?: string;

    @IsString()
    @IsOptional()
    guestPhone?: string;

    @IsString()
    @IsOptional()
    reason?: string;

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


