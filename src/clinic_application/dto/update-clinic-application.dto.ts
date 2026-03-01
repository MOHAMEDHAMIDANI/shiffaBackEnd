import { IsEnum, IsOptional, IsString } from 'class-validator';

export enum ApplicationStatus {
    PENDING = 'PENDING',
    APPROVED = 'APPROVED',
    REJECTED = 'REJECTED',
}

export class UpdateClinicApplicationDto {
    @IsEnum(ApplicationStatus)
    @IsOptional()
    status?: ApplicationStatus;

    @IsString()
    @IsOptional()
    notes?: string;
}
