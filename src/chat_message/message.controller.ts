import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '../auth/auth.guard';
import { MessageService } from './message.service';
import { CHAT_UPLOAD_OPTIONS } from './chat-upload.options';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

function me(req: any): string {
  const id = req?.user?.sub;
  if (!id) throw new BadRequestException('Not authenticated');
  return id;
}

/**
 * Messages. The sender / reader is always the authenticated user; their role
 * in the conversation is resolved server-side from their membership row, so
 * one person with several hats (doctor + clinic owner) just works.
 */
@Controller('conversations/:conversationId/messages')
@UseGuards(AuthGuard)
@AuthorizedInHandler('MessageService: verifyParticipant / assertCanSend, sender-only edit and delete')
export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  @Get()
  async getMessages(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Req() req: any,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    const limitNum = limit ? parseInt(limit, 10) : undefined;
    if (limitNum !== undefined && (isNaN(limitNum) || limitNum < 1 || limitNum > 200)) {
      throw new BadRequestException('limit must be between 1 and 200');
    }
    return this.messageService.getMessages({
      conversationId,
      userId: me(req),
      userType: undefined as any,
      limit: limitNum,
      before,
    });
  }

  @Post('text')
  async sendTextMessage(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Req() req: any,
    @Body()
    dto: {
      content: string;
      replyToId?: string;
      mentions?: Array<{ userId: string; userName: string; offset: number; length: number }>;
      deviceInfo?: string;
    },
  ) {
    if (!dto?.content?.trim()) throw new BadRequestException('content is required');
    return this.messageService.sendTextMessage({
      conversationId,
      senderId: me(req),
      senderType: undefined as any,
      content: dto.content,
      replyToId: dto.replyToId,
      mentions: dto.mentions,
      metadata: { ipAddress: req?.ip, deviceInfo: dto.deviceInfo },
    });
  }

  /** voiceData.url should be an uploaded attachment (/chat/attachments/:id). */
  @Post('voice')
  async sendVoiceMessage(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Req() req: any,
    @Body()
    dto: {
      voiceData: {
        url: string;
        duration: number;
        waveform?: number[];
        fileSize: number;
        mimeType: string;
        transcription?: string;
      };
      deviceInfo?: string;
    },
  ) {
    if (!dto?.voiceData?.url) throw new BadRequestException('voiceData is required');
    return this.messageService.sendVoiceMessage({
      conversationId,
      senderId: me(req),
      senderType: undefined as any,
      voiceData: dto.voiceData,
      metadata: { ipAddress: req?.ip, deviceInfo: dto.deviceInfo },
    });
  }

  @Post('files')
  async sendFileMessage(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Req() req: any,
    @Body()
    dto: {
      attachments: Array<{
        id?: string;
        url: string;
        fileName: string;
        fileSize: number;
        mimeType: string;
        thumbnailUrl?: string;
        fileHash?: string;
        fileType?: string;
        isDicom?: boolean;
      }>;
      caption?: string;
      deviceInfo?: string;
    },
  ) {
    if (!dto?.attachments?.length) throw new BadRequestException('attachments are required');
    return this.messageService.sendFileMessage({
      conversationId,
      senderId: me(req),
      senderType: undefined as any,
      attachments: dto.attachments,
      caption: dto.caption,
      metadata: { ipAddress: req?.ip, deviceInfo: dto.deviceInfo },
    });
  }

  @Patch(':messageId')
  async editMessage(
    @Param('messageId', ParseUUIDPipe) messageId: string,
    @Req() req: any,
    @Body() dto: { content: string },
  ) {
    if (!dto?.content?.trim()) throw new BadRequestException('content is required');
    return this.messageService.editMessage({
      messageId,
      userId: me(req),
      userType: undefined as any,
      newContent: dto.content,
    });
  }

  @Delete(':messageId')
  async deleteMessage(@Param('messageId', ParseUUIDPipe) messageId: string, @Req() req: any) {
    await this.messageService.deleteMessage({ messageId, userId: me(req), userType: undefined as any });
    return { success: true };
  }

  @Post('mark-read')
  async markAsRead(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Req() req: any,
    @Body() dto: { messageIds?: string[] },
  ) {
    await this.messageService.markAsRead({
      conversationId,
      userId: me(req),
      userType: undefined as any,
      messageIds: dto?.messageIds,
    });
    return { success: true };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file', CHAT_UPLOAD_OPTIONS))
  async uploadFile(
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    if (!file) throw new BadRequestException('file is required');
    return this.messageService.uploadAttachment({ conversationId, file, userId: me(req), userType: undefined as any });
  }

  @Post('share-medical-doc')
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
