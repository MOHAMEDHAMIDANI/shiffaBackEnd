import { IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreatePrescriptionHistoryDto {
    @IsUUID()
    @IsNotEmpty()
    prescriptionId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    action: string;

    @IsUUID()
    @IsNotEmpty()
    performedBy: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    performedByType: string;

    @IsOptional()
    changeDetails?: any;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    ipAddress?: string;

    @IsString()
    @IsOptional()
    @MaxLength(255)
    userAgent?: string;

    @IsDateString()
    @IsOptional()
    timestamp?: string;
}


