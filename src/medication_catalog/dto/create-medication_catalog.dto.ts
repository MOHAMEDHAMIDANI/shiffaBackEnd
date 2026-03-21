import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateMedicationCatalogDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  dci: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  nom_de_marque: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  forme?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  dosage?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  conditionnement?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  laboratoire?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  pays?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  liste_toxico?: string;

  @IsEnum(['ACTIVE', 'NON_RENOUVELE', 'RETRAIT'])
  @IsOptional()
  status?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
