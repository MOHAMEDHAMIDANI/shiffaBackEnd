import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DocumentRecordLinkService } from './document_record_link.service';
import { DocumentRecordLinkController } from './document_record_link.controller';
import { DocumentRecordLinkRepository } from './document_record_link.repository';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';

@Module({
  imports: [TypeOrmModule.forFeature([DocumentRecordLinkEntity])],
  providers: [DocumentRecordLinkService, DocumentRecordLinkRepository],
  controllers: [DocumentRecordLinkController],
  exports: [DocumentRecordLinkService, DocumentRecordLinkRepository],
})
export class DocumentRecordLinkModule {}
