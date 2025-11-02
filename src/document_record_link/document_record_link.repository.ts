import { Repository } from 'typeorm';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';


export class DocumentRecordLinkRepository {
    constructor(
        private readonly documentRecordLinkRepository: Repository<DocumentRecordLinkEntity>,
    ) {}
}
