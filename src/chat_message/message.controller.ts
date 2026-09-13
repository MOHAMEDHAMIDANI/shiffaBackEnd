import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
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
import { ParticipantType } from 'src/common/enum/all.enum';

@Controller('conversations/:conversationId/messages')
@UseGuards(AuthGuard)
export class MessageController {
  constructor(private readonly messageService: MessageService) {}

  @Get()
  async getMessages(
    @Param('conversationId') conversationId: string,
    @Query('userId') userId: string,
    @Query('userType') userType: ParticipantType,
    @Query('limit') limit?: string,
    @Query('before') before?: string,
  ) {
    if (!userId || !userType) {
      throw new BadRequestException('userId and userType are required');
    }

    const limitNum = limit ? parseInt(limit, 10) : undefined;
    if (limitNum && isNaN(limitNum)) {
      throw new BadRequestException('limit must be a valid number');
    }

    return this.messageService.getMessages({
      conversationId,
      userId,
      userType,
      limit: limitNum,
      before,
    });
  }

  @Post('text')
  async sendTextMessage(
    @Param('conversationId') conversationId: string,
    @Body()
    dto: {
      senderId: string;
      senderType: ParticipantType;
      content: string;
      replyToId?: string;
      mentions?: Array<{
        userId: string;
        userName: string;
        offset: number;
        length: number;
      }>;
      ipAddress?: string;
      deviceInfo?: string;
    },
  ) {
    if (!dto?.senderId || !dto?.senderType || !dto?.content) {
      throw new BadRequestException(
        'senderId, senderType and content are required',
      );
    }

    return this.messageService.sendTextMessage({
      conversationId,
      senderId: dto.senderId,
      senderType: dto.senderType,
      content: dto.content,
      replyToId: dto.replyToId,
      mentions: dto.mentions,
      metadata: {
        ipAddress: dto.ipAddress,
        deviceInfo: dto.deviceInfo,
      },
    });
  }

  @Post('voice')
  async sendVoiceMessage(
    @Param('conversationId') conversationId: string,
    @Body()
    dto: {
      senderId: string;
      senderType: ParticipantType;
      voiceData: {
        url: string;
        duration: number;
        waveform?: number[];
        fileSize: number;
        mimeType: string;
        transcription?: string;
      };
      ipAddress?: string;
      deviceInfo?: string;
    },
  ) {
    if (!dto?.senderId || !dto?.senderType || !dto?.voiceData) {
      throw new BadRequestException(
        'senderId, senderType and voiceData are required',
      );
    }

    return this.messageService.sendVoiceMessage({
      conversationId,
      senderId: dto.senderId,
      senderType: dto.senderType,
      voiceData: dto.voiceData,
      metadata: {
        ipAddress: dto.ipAddress,
        deviceInfo: dto.deviceInfo,
      },
    });
  }

  @Post('files')
  async sendFileMessage(
    @Param('conversationId') conversationId: string,
    @Body()
    dto: {
      senderId: string;
      senderType: ParticipantType;
      attachments: Array<{
        url: string;
        fileName: string;
        fileSize: number;
        mimeType: string;
        thumbnailUrl?: string;
        fileHash?: string;
        fileType?: string;
      }>;
      caption?: string;
      ipAddress?: string;
      deviceInfo?: string;
    },
  ) {
    if (!dto?.senderId || !dto?.senderType || !dto?.attachments) {
      throw new BadRequestException(
        'senderId, senderType and attachments are required',
      );
    }

    return this.messageService.sendFileMessage({
      conversationId,
      senderId: dto.senderId,
      senderType: dto.senderType,
      attachments: dto.attachments,
      caption: dto.caption,
      metadata: {
        ipAddress: dto.ipAddress,
        deviceInfo: dto.deviceInfo,
      },
    });
  }

  @Patch(':messageId')
  async editMessage(
    @Param('messageId') messageId: string,
    @Body() dto: { userId: string; userType: ParticipantType; content: string },
  ) {
    if (!dto?.userId || !dto?.userType || !dto?.content) {
      throw new BadRequestException(
        'userId, userType and content are required',
      );
    }

    return this.messageService.editMessage({
      messageId,
      userId: dto.userId,
      userType: dto.userType,
      newContent: dto.content,
    });
  }

  @Delete(':messageId')
  async deleteMessage(
    @Param('messageId') messageId: string,
    @Body() dto: { userId: string; userType: ParticipantType },
  ) {
    if (!dto?.userId || !dto?.userType) {
      throw new BadRequestException('userId and userType are required');
    }

    await this.messageService.deleteMessage({
      messageId,
      userId: dto.userId,
      userType: dto.userType,
    });

    return { success: true };
  }

  @Post('mark-read')
  async markAsRead(
    @Param('conversationId') conversationId: string,
    @Body()
    dto: { userId: string; userType: ParticipantType; messageIds?: string[] },
  ) {
    if (!dto?.userId || !dto?.userType) {
      throw new BadRequestException('userId and userType are required');
    }

    await this.messageService.markAsRead({
      conversationId,
      userId: dto.userId,
      userType: dto.userType,
      messageIds: dto.messageIds,
    });

    return { success: true };
  }

  @Post('upload')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @Param('conversationId') conversationId: string,
    @UploadedFile() file: Express.Multer.File,
    @Query('userId') queryUserId?: string,
    @Query('userType') queryUserType?: ParticipantType,
    @Body('userId') bodyUserId?: string,
    @Body('userType') bodyUserType?: ParticipantType,
    @Req() req?: any,
  ) {
    if (!file) {
      throw new BadRequestException('file is required');
    }
    const userId =
      bodyUserId || queryUserId || req?.user?.sub || req?.user?.id;
    const userType =
      bodyUserType || queryUserType || (req?.user?.role as ParticipantType);

    if (!userId) {
      throw new BadRequestException('userId is required');
    }

    return this.messageService.uploadAttachment({
      conversationId,
      file,
      userId,
      userType,
    });
  }

  @Post('share-medical-doc')
  async shareMedicalDoc(
    @Param('conversationId') conversationId: string,
    @Body()
    dto: {
      medicalDocumentId: string;
      userId?: string;
      userType?: ParticipantType;
    },
    @Req() req?: any,
  ) {
    if (!dto?.medicalDocumentId) {
      throw new BadRequestException('medicalDocumentId is required');
    }
    const userId = dto.userId || req?.user?.sub || req?.user?.id;
    const userType = dto.userType || (req?.user?.role as ParticipantType);

    if (!userId) {
      throw new BadRequestException('userId is required');
    }

    return this.messageService.shareMedicalDocument({
      conversationId,
      medicalDocumentId: dto.medicalDocumentId,
      userId,
      userType,
    });
  }
}
