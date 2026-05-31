import { IsBoolean, IsDateString, IsEnum, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, IsInt, Min } from 'class-validator';
import { appointment_status } from 'src/common/enum/all.enum';

export class CreateAppointmentDto {
    @IsUUID()
    @IsNotEmpty()
    slotId: string;

    @IsUUID()
    @IsOptional()
    userId?: string | null;

    @IsString()
    @IsOptional()
    guestName?: string | null;

    @IsString()
    @IsOptional()
    guestPhone?: string | null;

    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsEnum(appointment_status)
    @IsOptional()
    status?: appointment_status;

    @IsDateString()
    @IsOptional()
    statusChangedAt?: string;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsString()
    @IsOptional()
    symptoms?: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    appointmentType: string;

    @IsOptional()
    price?: number;

    @IsBoolean()
    @IsOptional()
    hasNotes?: boolean;

    @IsBoolean()
    @IsOptional()
    hasDocuments?: boolean;

    @IsInt()
    @IsOptional()
    @Min(0)
    documentCount?: number;

    @IsBoolean()
    @IsOptional()
    reminderSent?: boolean;

    @IsString()
    @IsOptional()
    insuranceDetails?: string;

    @IsString()
    @IsOptional()
    @MaxLength(20)
    bookingSource?: string;

    @IsInt()
    @IsOptional()
    @Min(1)
    queueNumber?: number;

    @IsBoolean()
    @IsOptional()
    isRecurring?: boolean;

    @IsUUID()
    @IsOptional()
    recurringPatternId?: string;

    @IsUUID()
    @IsOptional()
    recurringAppointmentId?: string;
}


