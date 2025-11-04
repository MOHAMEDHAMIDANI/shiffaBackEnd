import { PartialType } from '@nestjs/swagger';
import { CreateDocumentRecordLinkDto } from './create-document_record_link.dto';

export class UpdateDocumentRecordLinkDto extends PartialType(CreateDocumentRecordLinkDto) {}


