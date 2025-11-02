import { Repository } from 'typeorm';
import { DocumentPermissionEntity } from './entity/document_permission.entity';


export class DocumentPermissionRepository {
    constructor(
        private readonly documentPermissionRepository: Repository<DocumentPermissionEntity>,
    ) { }
}
