import {
  BadRequestException,
  Body,
  Controller,
  Param,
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

@Controller('chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(private readonly messageService: MessageService) {}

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
