import { EntityRepository, Repository } from 'typeorm';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';

@EntityRepository(DocumentRecordLinkEntity)
export class DocumentRecordLinkRepository extends Repository<DocumentRecordLinkEntity> {}
