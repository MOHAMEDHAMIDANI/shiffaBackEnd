import {
  IsUUID,
  IsBoolean,
  IsOptional,
  IsNotEmpty,
  IsEnum,
} from 'class-validator';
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
  doctor?: {
    id: string;
    userId: string;
    firstName?: string;
    lastName?: string;
    specialization?: string;
    profileImageUrl?: string;
  };
  static fromEntity(entity: PatientDoctorEntity): PatientDoctorResponseDto {
    const d: any = (entity as any).doctor;
    return {
      doctor: d
        ? {
            id: d.id,
            userId: d.userId,
            firstName: d.user?.firstName,
            lastName: d.user?.lastName,
            specialization: d.specialization,
            profileImageUrl: d.profileImageUrl,
          }
        : undefined,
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
