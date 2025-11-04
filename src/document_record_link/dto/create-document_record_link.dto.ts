import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateDocumentRecordLinkDto {
    @IsUUID()
    @IsNotEmpty()
    documentId: string;

    @IsUUID()
    @IsNotEmpty()
    recordId: string;

    @IsString()
    @IsOptional()
    @MaxLength(100)
    relationshipType?: string;
}


