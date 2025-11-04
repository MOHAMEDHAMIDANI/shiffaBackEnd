import { IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { appointment_status } from 'src/common/enum/all.enum';

export class CreateAppointmentSlotDto {
    @IsUUID()
    @IsNotEmpty()
    appointmentDayId: string;

    @IsUUID()
    @IsNotEmpty()
    clinicId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsDateString()
    @IsNotEmpty()
    startTime: string;

    @IsDateString()
    @IsNotEmpty()
    endTime: string;

    @IsEnum(appointment_status)
    @IsOptional()
    status?: appointment_status;

    @IsUUID()
    @IsOptional()
    userId?: string;

    @IsString()
    @IsOptional()
    @MaxLength(20)
    bookingType?: string;

    @IsInt()
    @IsOptional()
    @Min(1)
    slotNumber?: number;

    @IsBoolean()
    @IsOptional()
    isBooked?: boolean;

    @IsBoolean()
    @IsOptional()
    isBlocked?: boolean;

    @IsString()
    @IsOptional()
    @MaxLength(255)
    blockedReason?: string;
}


