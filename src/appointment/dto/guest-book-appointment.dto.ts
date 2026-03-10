import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class GuestBookAppointmentDto {
    @IsNotEmpty()
    @IsString()
    guestName: string;

    @IsNotEmpty()
    @IsString()
    guestPhone: string;

    @IsNotEmpty()
    @IsString()
    slotId: string;

    @IsOptional()
    @IsString()
    reason?: string;

    @IsOptional()
    @IsString()
    appointmentType?: string;
}
