import { IsDateString, IsMilitaryTime, IsNotEmpty, IsTimeZone } from "class-validator";

export class BookAppointmentDto {
    @IsNotEmpty()
    clinic_id: number;
    @IsNotEmpty()
    doctor_id: number;
    @IsNotEmpty()
    @IsDateString()
    date: Date;
    @IsMilitaryTime()
    @IsNotEmpty()
    start_time: string;
    @IsMilitaryTime()
    @IsNotEmpty()
    end_time: string;
}