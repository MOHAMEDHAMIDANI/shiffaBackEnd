import { EntityRepository, Repository } from 'typeorm';
import { DocumentPermissionEntity } from './entity/document_permission.entity';

@EntityRepository(DocumentPermissionEntity)
export class DocumentPermissionRepository extends Repository<DocumentPermissionEntity> {}
