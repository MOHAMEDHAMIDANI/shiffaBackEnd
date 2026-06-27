import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  Query,
  BadRequestException,
  ParseIntPipe,
  DefaultValuePipe,
  Patch,
} from '@nestjs/common';
import { DocumentRecordLinkService } from './document_record_link.service';
import { CreateDocumentRecordLinkDto } from './dto/create-document_record_link.dto';
import { DocumentRecordLinkEntity } from './entity/document_record_link.entity';

@Controller('document-record-links')
export class DocumentRecordLinkController {
  constructor(private readonly linkService: DocumentRecordLinkService) {}

  @Post()
  async createLink(
    @Body() createDto: CreateDocumentRecordLinkDto,
  ): Promise<DocumentRecordLinkEntity> {
    return this.linkService.createLink(createDto);
  }

  @Get(':documentId/:recordId')
  async getLink(
    @Param('documentId') documentId: string,
    @Param('recordId') recordId: string,
  ): Promise<DocumentRecordLinkEntity> {
    return this.linkService.getLink(documentId, recordId);
  }

  @Get('record/:recordId/documents')
  async getDocumentsForRecord(
    @Param('recordId') recordId: string,
  ): Promise<DocumentRecordLinkEntity[]> {
    return this.linkService.getDocumentsForRecord(recordId);
  }

  @Get('document/:documentId/records')
  async getRecordsForDocument(
    @Param('documentId') documentId: string,
  ): Promise<DocumentRecordLinkEntity[]> {
    return this.linkService.getRecordsForDocument(documentId);
  }

  @Delete(':documentId/:recordId')
  async deleteLink(
    @Param('documentId') documentId: string,
    @Param('recordId') recordId: string,
  ): Promise<{ message: string }> {
    await this.linkService.deleteLink(documentId, recordId);
    return { message: 'Link deleted successfully' };
  }

  @Get('relationship/:relationshipType')
  async getLinksByRelationshipType(
    @Param('relationshipType') relationshipType: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: DocumentRecordLinkEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.linkService.getLinksByRelationshipType(
      relationshipType,
      page,
      limit,
    );
  }

  @Patch(':documentId/:recordId')
  async updateLink(
    @Param('documentId') documentId: string,
    @Param('recordId') recordId: string,
    @Body('relationshipType') relationshipType: string,
  ): Promise<DocumentRecordLinkEntity> {
    if (!relationshipType) {
      throw new BadRequestException('Relationship type is required');
    }
    return this.linkService.updateLink(documentId, recordId, relationshipType);
  }

  @Get('record/:recordId/count')
  async countDocumentsForRecord(
    @Param('recordId') recordId: string,
  ): Promise<{ count: number }> {
    const count = await this.linkService.countDocumentsForRecord(recordId);
    return { count };
  }

  @Get('document/:documentId/count')
  async countRecordsForDocument(
    @Param('documentId') documentId: string,
  ): Promise<{ count: number }> {
    const count = await this.linkService.countRecordsForDocument(documentId);
    return { count };
  }
}
