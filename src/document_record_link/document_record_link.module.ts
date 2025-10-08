import { Module } from '@nestjs/common';
import { DocumentRecordLinkService } from './document_record_link.service';
import { DocumentRecordLinkController } from './document_record_link.controller';
import { DocumentRecordLinkService } from './document_record_link.service';

@Module({
  providers: [DocumentRecordLinkService],
  controllers: [DocumentRecordLinkController]
})
export class DocumentRecordLinkModule {}
