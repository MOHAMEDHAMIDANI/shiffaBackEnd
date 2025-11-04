import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreatePrescriptionItemDto {
    @IsUUID()
    @IsNotEmpty()
    prescriptionId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(255)
    medicationName: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    dosage: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    frequency: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    route: string;

    @IsInt()
    @IsNotEmpty()
    quantity: number;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    unit: string;

    @IsInt()
    @IsNotEmpty()
    durationDays: number;

    @IsString()
    @IsOptional()
    instructions?: string;

    @IsBoolean()
    @IsOptional()
    isGenericAllowed?: boolean;

    @IsBoolean()
    @IsOptional()
    isPriorityMedication?: boolean;

    @IsString()
    @IsOptional()
    warnings?: string;

    @IsOptional()
    unitPrice?: number;

    @IsOptional()
    totalPrice?: number;

    @IsInt()
    @IsOptional()
    sequenceNumber?: number;
}


