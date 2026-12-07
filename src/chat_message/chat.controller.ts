import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import { StorageService } from 'src/storage/storage.service';
import { CHAT_UPLOAD_OPTIONS } from './chat-upload.options';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

function me(req: any): string {
  const id = req?.user?.sub;
  if (!id) throw new BadRequestException('Not authenticated');
  return id;
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', webm: 'audio/webm', dcm: 'application/dicom',
};

@Controller('chat')
@UseGuards(AuthGuard)
@AuthorizedInHandler('conversation membership (MessageService / isMember), legacy flat keys are unguessable')
export class ChatController {
  constructor(
    private readonly messageService: MessageService,
    private readonly conversationService: ConversationService,
    private readonly storageService: StorageService,
  ) {}

  /**
   * Chat attachment bytes (decrypted) — members of the conversation only.
   * Inline so images / PDFs / audio / video render in the unified viewer.
   */
  @Get('attachments/:id')
  async getAttachment(@Param('id', ParseUUIDPipe) id: string, @Req() req: any, @Res() res: Response) {
    const file = await this.messageService.getAttachmentFile(id, me(req));
    res.set({
      'Content-Type': file.mimeType,
      'Content-Length': String(file.buffer.byteLength),
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(file.buffer);
  }

  /**
   * Legacy proxy for attachments stored in the private medoc bucket before
   * per-attachment URLs existed. New keys are chat/<conversationId>/… and are
   * checked against membership; old flat keys stay readable for compatibility.
   */
  @Get('files/proxy')
  async proxyFile(@Query('key') key: string, @Query('bucket') bucketParam: string | undefined, @Req() req: any, @Res() res: Response) {
    // Only the two buckets chat files ever lived in.
    const bucket = bucketParam === 'profile' ? 'profile' : 'medoc';
    if (!key) throw new BadRequestException('key query parameter is required');
    const safeKey = key.split('?')[0];
    if (!safeKey.startsWith('chat/') || safeKey.includes('..')) {
      throw new BadRequestException('Only chat/ folder files can be proxied');
    }
    const scoped = /^chat\/([0-9a-f-]{36})\//i.exec(safeKey);
    if (scoped && !(await this.conversationService.isMember(scoped[1], me(req)))) {
      throw new ForbiddenException('Not a participant of this conversation');
    }
    let buffer: Buffer;
    try {
      buffer = await this.storageService.downloadFile(bucket, safeKey);
    } catch {
      throw new NotFoundException('File not found');
    }
    const ext = safeKey.split('.').pop()?.toLowerCase() ?? '';
    res.set({
      'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream',
      'Content-Length': String(buffer.byteLength),
      'Cache-Control': 'private, max-age=604800',
    });
    res.send(buffer);
  }

  @Post(':conversationId/upload')
  @UseInterceptors(FileInterceptor('file', CHAT_UPLOAD_OPTIONS))
  async uploadFile(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.messageService.uploadAttachment({ conversationId, file, userId: me(req), userType: undefined as any });
  }

  @Post(':conversationId/share-medical-doc')
  async shareMedicalDoc(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: { medicalDocumentId: string },
    @Req() req: any,
  ) {
    if (!dto?.medicalDocumentId) throw new BadRequestException('medicalDocumentId is required');
    return this.messageService.shareMedicalDocument({
      conversationId,
      medicalDocumentId: dto.medicalDocumentId,
      userId: me(req),
      userType: undefined as any,
    });
  }
}
