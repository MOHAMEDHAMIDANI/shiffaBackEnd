import {
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateMedicationCatalogDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  genericName?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  dosageForms?: string[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  strengths?: string[];

  @IsString()
  @IsOptional()
  @MaxLength(200)
  manufacturer?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  therapeuticClass?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  atcCode?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
