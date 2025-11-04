import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateMedicalRecordDto {
    @IsUUID()
    @IsNotEmpty()
    userId: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(100)
    recordType: string;

    @IsNotEmpty()
    data: any;

    @IsUUID()
    @IsNotEmpty()
    createdBy: string;

    @IsString()
    @IsNotEmpty()
    @MaxLength(50)
    createdByType: string;
}


