import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TypingIndicatorService } from './typing_indicator.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller('typing')
@AuthorizedInHandler('assertParticipant in every handler')
export class TypingIndicatorController {
  constructor(
    private readonly typingService: TypingIndicatorService,
    private readonly dataSource: DataSource,
  ) {}

  /** Only members of a conversation can see or signal typing in it. */
  private async assertParticipant(conversationId: string, userId: string) {
    if (!UUID_RE.test(String(conversationId ?? ''))) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
    const rows = await this.dataSource.query(
      `SELECT 1 FROM conversation_participant WHERE conversation_id = $1 AND "participantId" = $2 LIMIT 1`,
      [conversationId, userId],
    );
    if (!rows.length) {
      throw new ForbiddenException('You do not have permission to access this resource');
    }
  }

  @Post('start')
  async startTyping(
    @Req() req: any,
    @Body()
    dto: {
      conversationId: string;
      userId: string;
      userType: string;
      userName?: string;
    },
  ) {
    if (!dto?.conversationId || !dto?.userId || !dto?.userType) {
      throw new BadRequestException(
        'conversationId, userId and userType are required',
      );
    }
    await this.assertParticipant(dto.conversationId, req.user.sub);
    // never let a caller type "as" someone else
    await this.typingService.startTyping({ ...dto, userId: req.user.sub });
    return { success: true };
  }

  @Post('stop')
  async stopTyping(
    @Req() req: any,
    @Body() dto: { conversationId: string; userId: string },
  ) {
    if (!dto?.conversationId || !dto?.userId) {
      throw new BadRequestException('conversationId and userId are required');
    }
    await this.assertParticipant(dto.conversationId, req.user.sub);
    await this.typingService.stopTyping({ ...dto, userId: req.user.sub });
    return { success: true };
  }

  @Get(':conversationId')
  async getTypingUsers(
    @Param('conversationId') conversationId: string,
    @Req() req: any,
  ) {
    await this.assertParticipant(conversationId, req.user.sub);
    return this.typingService.getTypingUsers(conversationId);
  }
}
