import {
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { security_level } from 'src/common/enum/all.enum';

export class UpdateMedicalDocumentDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  title?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsArray()
  @IsOptional()
  tags?: string[];

  @IsEnum(security_level)
  @IsOptional()
  securityLevel?: security_level;
}
