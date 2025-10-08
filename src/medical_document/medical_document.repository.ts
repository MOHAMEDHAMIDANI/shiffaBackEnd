import { EntityRepository, Repository } from 'typeorm';
import { MedicalDocumentEntity } from './entity/medical_document.entity';

@EntityRepository(MedicalDocumentEntity)
export class MedicalDocumentRepository extends Repository<MedicalDocumentEntity> {}
