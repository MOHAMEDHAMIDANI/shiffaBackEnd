import { IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { prescription_status } from 'src/common/enum/all.enum';

export class CreatePrescriptionDto {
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
    @MaxLength(100)
    prescriptionNumber: string;

    @IsDateString()
    @IsNotEmpty()
    prescriptionDate: string;

    @IsDateString()
    @IsOptional()
    expiryDate?: string;

    @IsEnum(prescription_status)
    @IsOptional()
    status?: prescription_status;

    @IsString()
    @IsOptional()
    diagnosis?: string;

    @IsString()
    @IsOptional()
    notes?: string;

    @IsString()
    @IsOptional()
    allergies?: string;

    @IsInt()
    @IsOptional()
    refillsAllowed?: number;

    @IsInt()
    @IsOptional()
    refillsUsed?: number;

    @IsBoolean()
    @IsOptional()
    isElectronic?: boolean;

    @IsString()
    @IsOptional()
    qrCode?: string;

    @IsString()
    @IsOptional()
    digitalSignature?: string;

    @IsBoolean()
    @IsOptional()
    isPrinted?: boolean;

    @IsDateString()
    @IsOptional()
    printedAt?: string;

    @IsBoolean()
    @IsOptional()
    isDispensed?: boolean;

    @IsDateString()
    @IsOptional()
    dispensedAt?: string;

    @IsString()
    @IsOptional()
    dispensedBy?: string;
}


