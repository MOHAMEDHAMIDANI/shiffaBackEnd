import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
} from 'class-validator';

export class AccessPolicyDto {
  @IsArray()
  @IsOptional()
  allowedIpRanges?: string[];

  @IsArray()
  @IsOptional()
  deniedIpRanges?: string[];

  @IsArray()
  @IsOptional()
  allowedCountries?: string[];

  @IsArray()
  @IsOptional()
  deniedCountries?: string[];

  @IsOptional()
  timeRestrictions?: {
    daysOfWeek?: number[];
    startTime?: string;
    endTime?: string;
    timezone?: string;
    blackoutDates?: string[];
  };

  @IsArray()
  @IsOptional()
  allowedDeviceIds?: string[];

  @IsEnum(['MOBILE', 'DESKTOP', 'TABLET', 'ANY'])
  @IsOptional()
  allowedDeviceTypes?: 'MOBILE' | 'DESKTOP' | 'TABLET' | 'ANY';

  @IsOptional()
  maxAccessesPerHour?: number;

  @IsOptional()
  maxAccessesPerDay?: number;

  @IsOptional()
  maxDownloadsPerDay?: number;

  @IsBoolean()
  @IsOptional()
  requireMfa?: boolean;

  @IsBoolean()
  @IsOptional()
  requireDeviceVerification?: boolean;

  @IsBoolean()
  @IsOptional()
  requireVpn?: boolean;

  @IsOptional()
  minimumRiskScore?: number;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @IsString()
  @IsOptional()
  createdBy?: string;
}
