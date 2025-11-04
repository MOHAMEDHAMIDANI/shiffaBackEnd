import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateClinicQueueDto {
    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsUUID()
    @IsOptional()
    appointmentId?: string;

    @IsUUID()
    @IsOptional()
    doctorId?: string;

    @IsInt()
    @IsNotEmpty()
    queueNumber: number;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    status: string;

    @IsString()
    @IsOptional()
    @MaxLength(50)
    priority?: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    queueType: string;

    @IsDateString()
    @IsNotEmpty()
    queueDate: string;

    @IsDateString()
    @IsNotEmpty()
    checkInTime: string;

    @IsDateString()
    @IsOptional()
    calledTime?: string;

    @IsDateString()
    @IsOptional()
    serviceStartTime?: string;

    @IsDateString()
    @IsOptional()
    serviceEndTime?: string;

    @IsInt()
    @IsOptional()
    estimatedWaitMinutes?: number;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    serviceType?: string;

    @IsBoolean()
    @IsOptional()
    notificationSent?: boolean;

    @IsString()
    @IsOptional()
    @MaxLength(20)
    counterNumber?: string;
}


