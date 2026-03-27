import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';

@Injectable()
export class DocumentRecordLinkRepository {
    constructor(
        @InjectRepository(DocumentRecordLinkEntity)
        private readonly documentRecordLinkRepository: Repository<DocumentRecordLinkEntity>,
    ) { }

    async createLink(link: Partial<DocumentRecordLinkEntity>): Promise<DocumentRecordLinkEntity> {
        return this.documentRecordLinkRepository.save(link);
    }

    async findLink(
        documentId: string,
        recordId: string,
    ): Promise<DocumentRecordLinkEntity | null> {
        return this.documentRecordLinkRepository.findOne({
            where: { documentId, recordId },
            relations: ['document', 'record'],
        });
    }

    async findDocumentsByRecordId(recordId: string): Promise<DocumentRecordLinkEntity[]> {
        return this.documentRecordLinkRepository.find({
            where: { recordId },
            relations: ['document'],
            order: { createdAt: 'DESC' },
        });
    }

    async findRecordsByDocumentId(documentId: string): Promise<DocumentRecordLinkEntity[]> {
        return this.documentRecordLinkRepository.find({
            where: { documentId },
            relations: ['record'],
            order: { createdAt: 'DESC' },
        });
    }

    async deleteLink(documentId: string, recordId: string): Promise<void> {
        await this.documentRecordLinkRepository.delete({
            documentId,
            recordId,
        });
    }

    async findLinksByRelationshipType(
        relationshipType: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: DocumentRecordLinkEntity[]; total: number }> {
        const [data, total] = await this.documentRecordLinkRepository.findAndCount({
            where: { relationshipType },
            relations: ['document', 'record'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async findLinksByDocumentAndRelationshipType(
        documentId: string,
        relationshipType: string,
    ): Promise<DocumentRecordLinkEntity[]> {
        return this.documentRecordLinkRepository.find({
            where: { documentId, relationshipType },
            relations: ['record'],
            order: { createdAt: 'DESC' },
        });
    }

    async findLinksWithDocumentAndRecord(
        documentId: string,
        recordId: string,
    ): Promise<DocumentRecordLinkEntity | null> {
        return this.documentRecordLinkRepository.findOne({
            where: { documentId, recordId },
            relations: ['document', 'record'],
        });
    }

    async updateLink(
        documentId: string,
        recordId: string,
        updateData: Partial<DocumentRecordLinkEntity>,
    ): Promise<DocumentRecordLinkEntity> {
        await this.documentRecordLinkRepository.update(
            { documentId, recordId },
            updateData,
        );
        return this.findLink(documentId, recordId);
    }

    async countLinksByRecordId(recordId: string): Promise<number> {
        return this.documentRecordLinkRepository.count({
            where: { recordId },
        });
    }

    async countLinksByDocumentId(documentId: string): Promise<number> {
        return this.documentRecordLinkRepository.count({
            where: { documentId },
        });
    }

    async deleteLinksForDocument(documentId: string): Promise<void> {
        await this.documentRecordLinkRepository.delete({ documentId });
    }

    async deleteLinksForRecord(recordId: string): Promise<void> {
        await this.documentRecordLinkRepository.delete({ recordId });
    }
}
