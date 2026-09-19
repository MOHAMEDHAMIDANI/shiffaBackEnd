import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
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
import { StorageService } from 'src/storage/storage.service';
import { ParticipantType } from 'src/common/enum/all.enum';

@Controller('chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(
    private readonly messageService: MessageService,
    private readonly storageService: StorageService,
  ) {}

  /**
   * Proxy endpoint for old chat attachments stored in the private medoc bucket.
   * The browser cannot access medoc URLs directly (private bucket, signature
   * mismatch through reverse proxy).  This endpoint fetches the object from
   * S3 server-side and streams it back so the browser never needs credentials.
   *
   * Usage: GET /chat/files/proxy?key=chat%2Ffilename.jpg
   */
  @Get('files/proxy')
  async proxyFile(@Query('key') key: string, @Res() res: Response) {
    if (!key) {
      throw new BadRequestException('key query parameter is required');
    }

    // Security: only allow keys inside the chat/ folder of medoc bucket
    const safeKey = key.split('?')[0]; // strip any query params
    if (!safeKey.startsWith('chat/')) {
      throw new BadRequestException('Only chat/ folder files can be proxied');
    }

    let buffer: Buffer;
    try {
      buffer = await this.storageService.downloadFile('medoc', safeKey);
    } catch (err: any) {
      throw new NotFoundException(`File not found: ${safeKey}`);
    }

    // Infer content-type from extension
    const ext = safeKey.split('.').pop()?.toLowerCase() ?? '';
    const mimeMap: Record<string, string> = {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      gif: 'image/gif',
      webp: 'image/webp',
      bmp: 'image/bmp',
      svg: 'image/svg+xml',
      pdf: 'application/pdf',
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg',
      wav: 'audio/wav',
      webm: 'audio/webm',
      dcm: 'application/dicom',
    };
    const contentType = mimeMap[ext] ?? 'application/octet-stream';

    res.set({
      'Content-Type': contentType,
      'Content-Length': buffer.byteLength,
      'Cache-Control': 'private, max-age=604800', // 7 days
    });
    res.send(buffer);
  }

  @Post(':conversationId/upload')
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
    const userId = bodyUserId || queryUserId || req?.user?.sub || req?.user?.id;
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

  @Post(':conversationId/share-medical-doc')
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
