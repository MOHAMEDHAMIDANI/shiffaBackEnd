import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, IsInt, Min } from 'class-validator';

export class CreateVideoConsultationDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsOptional()
    appointmentId?: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    status: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    consultationType: string;

    @IsDateString()
    @IsNotEmpty()
    scheduledAt: string;

    @IsDateString()
    @IsOptional()
    startedAt?: string;

    @IsDateString()
    @IsOptional()
    endedAt?: string;

    @IsInt()
    @IsOptional()
    @Min(0)
    duration?: number;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsString()
    @IsOptional()
    symptoms?: string;

    @IsString()
    @IsOptional()
    diagnosis?: string;

    @IsString()
    @IsOptional()
    prescription?: string;

    @IsString()
    @IsOptional()
    recommendations?: string;

    @IsString()
    @IsOptional()
    meetingId?: string;

    @IsString()
    @IsOptional()
    meetingUrl?: string;

    @IsString()
    @IsOptional()
    recordingUrl?: string;

    @IsBoolean()
    @IsOptional()
    isPaid?: boolean;

    @IsString()
    @IsOptional()
    invoiceId?: string;

    @IsOptional()
    consultationFee?: number;
}


