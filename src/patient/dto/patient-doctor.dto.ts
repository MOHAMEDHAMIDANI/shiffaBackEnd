import { IsUUID, IsBoolean, IsOptional, IsNotEmpty, IsEnum } from 'class-validator';
import { PatientDoctorEntity } from '../entity/patient-doctor.entity';

export enum PatientDoctorRelationship {
    PRIMARY = 'PRIMARY',
    REFERRING = 'REFERRING',
    TREATING = 'TREATING',
}

export class CreatePatientDoctorDto {
    @IsUUID()
    @IsNotEmpty()
    patientId: string;

    @IsUUID()
    @IsNotEmpty()
    doctorId: string;

    @IsEnum(PatientDoctorRelationship)
    @IsOptional()
    relationship?: PatientDoctorRelationship;

    @IsUUID()
    @IsOptional()
    branchId?: string; // if you want to scope the relationship to a clinic branch

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}
export class UpdatePatientDoctorDto {
    @IsEnum(PatientDoctorRelationship)
    @IsOptional()
    relationship?: PatientDoctorRelationship;

    @IsUUID()
    @IsOptional()
    branchId?: string;

    @IsBoolean()
    @IsOptional()
    isActive?: boolean;
}
export class PatientDoctorResponseDto {
    id: string;
    patientId: string;
    doctorId: string;
    relationship?: PatientDoctorRelationship;
    branchId?: string;
    isActive: boolean;
    linkedAt: Date;
    static fromEntity(entity: PatientDoctorEntity): PatientDoctorResponseDto {
        return {
            id: entity.id,
            patientId: entity.patientId,
            doctorId: entity.doctorId,
            relationship: entity.relationship,
            branchId: entity.branchId,
            isActive: entity.isActive,
            linkedAt: entity.linkedAt,
        };
    }
}
