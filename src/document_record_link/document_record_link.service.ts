import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { DocumentRecordLinkRepository } from './document_record_link.repository';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';
import { CreateDocumentRecordLinkDto } from './dto/create-document_record_link.dto';

export enum RelationshipType {
  SOURCE_DOCUMENT = 'SOURCE_DOCUMENT',
  SUPPORTING_EVIDENCE = 'SUPPORTING_EVIDENCE',
  PRESCRIPTION = 'PRESCRIPTION',
  IMAGING_REPORT = 'IMAGING_REPORT',
  INTERPRETATION = 'INTERPRETATION',
  REFERENCE = 'REFERENCE',
}

@Injectable()
export class DocumentRecordLinkService {
  constructor(private readonly linkRepository: DocumentRecordLinkRepository) {}

  async createLink(
    createDto: CreateDocumentRecordLinkDto,
  ): Promise<DocumentRecordLinkEntity> {
    // Validate IDs
    if (!createDto.documentId) {
      throw new BadRequestException('Document ID is required');
    }

    if (!createDto.recordId) {
      throw new BadRequestException('Record ID is required');
    }

    // Validate relationship type
    if (createDto.relationshipType) {
      const validTypes = Object.values(RelationshipType);
      if (
        !validTypes.includes(createDto.relationshipType as RelationshipType)
      ) {
        throw new BadRequestException(
          `Invalid relationship type. Allowed types: ${validTypes.join(', ')}`,
        );
      }
    }

    // Check for existing link
    const existingLink = await this.linkRepository.findLink(
      createDto.documentId,
      createDto.recordId,
    );

    if (existingLink) {
      throw new ConflictException(
        'Link between this document and record already exists',
      );
    }

    // Create link
    const link = await this.linkRepository.createLink({
      ...createDto,
      relationshipType:
        createDto.relationshipType || RelationshipType.REFERENCE,
      createdAt: new Date(),
    });

    return link;
  }

  async getLink(
    documentId: string,
    recordId: string,
  ): Promise<DocumentRecordLinkEntity> {
    if (!documentId || !recordId) {
      throw new BadRequestException('Document ID and Record ID are required');
    }

    const link = await this.linkRepository.findLink(documentId, recordId);
    if (!link) {
      throw new NotFoundException('Link between document and record not found');
    }
    return link;
  }

  async getDocumentsForRecord(
    recordId: string,
  ): Promise<DocumentRecordLinkEntity[]> {
    if (!recordId) {
      throw new BadRequestException('Record ID is required');
    }
    return this.linkRepository.findDocumentsByRecordId(recordId);
  }

  async getRecordsForDocument(
    documentId: string,
  ): Promise<DocumentRecordLinkEntity[]> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    return this.linkRepository.findRecordsByDocumentId(documentId);
  }

  async deleteLink(documentId: string, recordId: string): Promise<void> {
    if (!documentId || !recordId) {
      throw new BadRequestException('Document ID and Record ID are required');
    }

    const link = await this.getLink(documentId, recordId);
    if (!link) {
      throw new NotFoundException('Link not found');
    }

    await this.linkRepository.deleteLink(documentId, recordId);
  }

  async getLinksByRelationshipType(
    relationshipType: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: DocumentRecordLinkEntity[]; total: number }> {
    const validTypes = Object.values(RelationshipType);
    if (!validTypes.includes(relationshipType as RelationshipType)) {
      throw new BadRequestException(
        `Invalid relationship type. Allowed types: ${validTypes.join(', ')}`,
      );
    }

    return this.linkRepository.findLinksByRelationshipType(
      relationshipType,
      page,
      limit,
    );
  }

  async getLinksWithDocumentAndRecord(
    documentId: string,
    recordId: string,
  ): Promise<DocumentRecordLinkEntity> {
    if (!documentId || !recordId) {
      throw new BadRequestException('Document ID and Record ID are required');
    }

    const link = await this.linkRepository.findLinksWithDocumentAndRecord(
      documentId,
      recordId,
    );

    if (!link) {
      throw new NotFoundException('Link not found');
    }

    return link;
  }

  async updateLink(
    documentId: string,
    recordId: string,
    relationshipType: string,
  ): Promise<DocumentRecordLinkEntity> {
    if (!documentId || !recordId) {
      throw new BadRequestException('Document ID and Record ID are required');
    }

    if (!relationshipType) {
      throw new BadRequestException('Relationship type is required');
    }

    const validTypes = Object.values(RelationshipType);
    if (!validTypes.includes(relationshipType as RelationshipType)) {
      throw new BadRequestException(
        `Invalid relationship type. Allowed types: ${validTypes.join(', ')}`,
      );
    }

    const link = await this.getLink(documentId, recordId);
    if (!link) {
      throw new NotFoundException('Link not found');
    }

    return this.linkRepository.updateLink(documentId, recordId, {
      relationshipType,
    });
  }

  async countDocumentsForRecord(recordId: string): Promise<number> {
    if (!recordId) {
      throw new BadRequestException('Record ID is required');
    }
    return this.linkRepository.countLinksByRecordId(recordId);
  }

  async countRecordsForDocument(documentId: string): Promise<number> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    return this.linkRepository.countLinksByDocumentId(documentId);
  }

  async deleteAllLinksForDocument(documentId: string): Promise<void> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    await this.linkRepository.deleteLinksForDocument(documentId);
  }

  async deleteAllLinksForRecord(recordId: string): Promise<void> {
    if (!recordId) {
      throw new BadRequestException('Record ID is required');
    }
    await this.linkRepository.deleteLinksForRecord(recordId);
  }
}
