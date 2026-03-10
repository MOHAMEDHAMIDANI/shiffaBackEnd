import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateDocumentRecordLinkDto {
  @IsString()
  @IsOptional()
  @MaxLength(100)
  relationshipType?: string;
}


