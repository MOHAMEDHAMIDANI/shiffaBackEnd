import { IsDateString, IsMilitaryTime, IsNotEmpty, IsTimeZone } from "class-validator";

export class BookAppointmentDto {
    @IsNotEmpty()
    clinicId: string;
    @IsNotEmpty()
    doctorId: string;
    @IsNotEmpty()
    @IsDateString()
    date: Date;
    @IsMilitaryTime()
    @IsNotEmpty()
    startTime: string;
    @IsMilitaryTime()
    @IsNotEmpty()
    endTime: string;
}