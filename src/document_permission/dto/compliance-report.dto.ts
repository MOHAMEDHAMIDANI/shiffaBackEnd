import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsUUID,
} from 'class-validator';

export class ComplianceReportDto {
  @IsEnum([
    'HIPAA',
    'GDPR',
    'INTERNAL_AUDIT',
    'QUARTERLY',
    'ANNUAL',
    'INCIDENT',
  ])
  reportType:
    | 'HIPAA'
    | 'GDPR'
    | 'INTERNAL_AUDIT'
    | 'QUARTERLY'
    | 'ANNUAL'
    | 'INCIDENT';

  @IsDateString()
  @IsNotEmpty()
  periodStart: string;

  @IsDateString()
  @IsNotEmpty()
  periodEnd: string;

  @IsUUID()
  @IsNotEmpty()
  generatedBy: string;

  @IsOptional()
  includeRecommendations?: boolean;
}
