import { ArrayNotEmpty, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

/** POST /permissions/share — patient (or custodian) grants access directly. */
export class ShareDocumentsDto {
  @IsArray()
  @ArrayNotEmpty()
  @IsUUID('all', { each: true })
  documentIds: string[];

  /** User id of the doctor / user receiving access. */
  @IsUUID()
  granteeId: string;

  @IsEnum(['VIEW', 'DOWNLOAD'])
  permission: 'VIEW' | 'DOWNLOAD';

  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  durationDays?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  purpose?: string;
}

/** Body of approve / deny. */
export class RespondRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  responseNote?: string;

  /** Approver may shorten / set the access end date. */
  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}
