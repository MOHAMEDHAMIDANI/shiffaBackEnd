import {
  IsString, IsBoolean, IsOptional, IsEnum, IsArray,
  MinLength, MaxLength, Matches,
  isNotEmpty,
  IsNotEmpty
} from 'class-validator';
import { CreateBranchDto } from 'src/clinic_branch/dto/create-clinic_branch.dto';
import { clinic_type } from 'src/common/enum/all.enum';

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
    message: 'Subdomain can only contain lowercase letters, numbers, and hyphens'
  })
  @MinLength(3)
  @MaxLength(50)
  subdomain: string;

  @IsNotEmpty()
  @IsArray()
  @IsString({ each: true })
  services?: string[];

  @IsOptional()
  @IsString()
  logoImageUrl?: string;

  @IsOptional()
  @IsString()
  bannerImageUrl?: string;

  @IsOptional()
  @IsBoolean()
  documentUploadEnabled?: boolean ;

  @IsNotEmpty()
  firstBranch: CreateBranchDto;
}