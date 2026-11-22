import {
  IsString,
  IsBoolean,
  IsOptional,
  IsEnum,
  MinLength,
  MaxLength,
  Matches,
  IsNotEmpty,
} from 'class-validator';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { clinic_type } from 'src/common/enum/all.enum';
import { IsArray, IsNotIn } from 'class-validator';

/**
 * Subdomains that would collide with app routes (/<subdomain> is the public page and
 * routes are case-insensitive, e.g. /pharmacy would open the pharmacy portal).
 */
export const RESERVED_SUBDOMAINS = [
  'admin', 'api', 'app', 'auth', 'claim-invitation', 'clinic', 'demo', 'display', 'displaydoctor', 'doc', 'doctor',
  'entraide', 'healthlibrary', 'internal', 'joinus', 'lab', 'login', 'noaccess', 'notifications', 'our-clinics',
  'ourclinics', 'pharmacy', 'privacy', 'public', 'radiology', 'restore', 'search', 'signup', 'static', 'terms',
  'ticket', 'track', 'user', 'verify', 'www',
];

export class CreateClinicDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(200)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(10)
  @MaxLength(1000)
  description: string;

  @IsEnum(clinic_type)
  @IsNotEmpty()
  type: clinic_type;

  @IsString()
  @IsNotEmpty()
  @Matches(/^[a-z0-9-]+$/, {
    message:
      'Subdomain can only contain lowercase letters, numbers, and hyphens',
  })
  @IsNotIn(RESERVED_SUBDOMAINS, { message: 'This subdomain is reserved, please choose another one' })
  @MinLength(3)
  @MaxLength(50)
  subdomain: string;

  @IsOptional()
  @IsString()
  logoImageUrl?: string;

  @IsOptional()
  @IsString()
  bannerImageUrl?: string;

  @IsOptional()
  @IsBoolean()
  documentUploadEnabled?: boolean;

  @IsOptional()
  @IsString()
  biography?: string;

  @IsOptional()
  @IsArray()
  faqs?: any[];

  @IsOptional()
  @IsArray()
  services?: any[];

  @IsOptional()
  @IsString()
  openingDate?: string;

  @IsOptional()
  @IsString()
  licenseNumber?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsNotEmpty()
  firstBranch: CreateBranchDto;
}
