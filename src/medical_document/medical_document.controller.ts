import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  BadRequestException,
  ParseIntPipe,
  DefaultValuePipe,
  Res,
} from '@nestjs/common';
import { MedicalDocumentService } from './medical_document.service';
import { CreateMedicalDocumentDto } from './dto/create-medical_document.dto';
import { UpdateMedicalDocumentDto } from './dto/update-medical_document.dto';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { security_level } from 'src/common/enum/all.enum';
import { Action, DocumentAccessGuard } from 'src/document_permission/guards/document-access.guard';
import { AuditInterceptor } from 'src/document_permission/interceptors/audit.interceptor';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('medical-documents')
@UseGuards(AuthGuard)
export class MedicalDocumentController {
  constructor(private readonly documentService: MedicalDocumentService) {}

  @Post('upload')
  async uploadDocument(
    @Body() createDto: CreateMedicalDocumentDto,
  ): Promise<MedicalDocumentEntity> {
    // Validate documentDate
    if (!createDto.documentDate) {
      throw new BadRequestException('Document date is required');
    }

    return this.documentService.uploadDocument(createDto);
  }

  @Get(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('VIEW')
  async getDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
  ): Promise<MedicalDocumentEntity> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.documentService.getDocumentById(documentId);
  }

  @Get('user/:userId')
  async getUserDocuments(
    @Param('userId') userId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUserDocuments(userId, page, limit);
  }

  @Get('user/:userId/search')
  async searchDocuments(
    @Param('userId') userId: string,
    @Query('search') searchTerm: string,
    @Query('documentType') documentType?: string,
    @Query('securityLevel') securityLevel?: security_level,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.searchDocuments(
      userId,
      searchTerm,
      documentType,
      securityLevel,
      page,
      limit,
    );
  }

  @Patch(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('EDIT')
  async updateDocumentMetadata(
    @Param('id') documentId: string,
    @Body() updateDto: UpdateMedicalDocumentDto,
    @Query('userId') userId: string,
  ): Promise<MedicalDocumentEntity> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.documentService.updateDocumentMetadata(documentId, updateDto, userId);
  }

  @Patch(':id/verify')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('EDIT')
  async verifyDocument(
    @Param('id') documentId: string,
    @Query('verifiedById') verifiedById: string,
  ): Promise<MedicalDocumentEntity> {
    if (!verifiedById) {
      throw new BadRequestException('Verified by ID is required');
    }
    return this.documentService.verifyDocument(documentId, verifiedById);
  }

  @Delete(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('DELETE')
  async archiveDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
  ): Promise<{ message: string }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    await this.documentService.archiveDocument(documentId, userId);
    return { message: 'Document archived successfully' };
  }

  @Get('user/:userId/appointment/:appointmentId')
  async getDocumentsByAppointment(
    @Param('appointmentId') appointmentId: string,
  ): Promise<MedicalDocumentEntity[]> {
    return this.documentService.getDocumentsByAppointment(appointmentId);
  }

  @Get('user/:userId/date-range')
  async getDocumentsByDateRange(
    @Param('userId') userId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getDocumentsByDateRange(
      userId,
      new Date(startDate),
      new Date(endDate),
      page,
      limit,
    );
  }

  @Get('user/:userId/tags')
  async getDocumentsByTags(
    @Param('userId') userId: string,
    @Query('tags') tags: string[],
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getDocumentsByTags(userId, tags, page, limit);
  }

  @Get('unverified/list')
  async getUnverifiedDocuments(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUnverifiedDocuments(page, limit);
  }

  @Get('user/:userId/count')
  async getUserDocumentCount(@Param('userId') userId: string): Promise<{ count: number }> {
    const count = await this.documentService.getUserDocumentCount(userId);
    return { count };
  }

  @Get(':id/decrypt')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('DOWNLOAD')
  async decryptDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
    @Res() response: any,
  ): Promise<void> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    // Decrypt and return file
    const tempPath = `/tmp/decrypted_${documentId}`;
    try {
      await this.documentService.decryptAndGetDocument(documentId, tempPath);
      response.download(tempPath);
    } catch (error) {
      throw new BadRequestException(`Failed to decrypt document: ${error.message}`);
    }
  }
}
