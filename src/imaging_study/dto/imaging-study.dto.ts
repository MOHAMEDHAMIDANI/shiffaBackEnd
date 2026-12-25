import { IsBoolean, IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class RegisterStudyDto {
  @IsUUID() patientId: string;
  @IsUUID() documentId: string;
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsIn(['UPLOAD', 'DEVICE']) source?: 'UPLOAD' | 'DEVICE';
  @IsOptional() @IsString() @MaxLength(128) studyInstanceUid?: string;
  @IsOptional() @IsString() @MaxLength(32) modality?: string;
  @IsOptional() @IsString() @MaxLength(255) studyDescription?: string;
  @IsOptional() @IsString() @MaxLength(128) bodyPart?: string;
  @IsOptional() @IsString() studyDate?: string;
  @IsOptional() @IsInt() @Min(0) seriesCount?: number;
  @IsOptional() @IsInt() @Min(0) imageCount?: number;
  @IsOptional() @IsBoolean() sharedWithPatient?: boolean;
}

export class AttachStudyDto {
  @IsOptional() @IsUUID() orderId?: string;
  @IsOptional() @IsUUID() patientId?: string;
}

export class ResolveStudyDto {
  @IsIn(['REDO', 'EXTRA', 'WRONG_EXAM']) action: 'REDO' | 'EXTRA' | 'WRONG_EXAM';
}

export class StudySharingDto {
  @IsBoolean() shared: boolean;
}

export class PublicLinkDto {
  @IsOptional() @IsInt() @Min(1) @Max(30) days?: number;
}
