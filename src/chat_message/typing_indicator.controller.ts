import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { TypingIndicatorService } from './typing_indicator.service';

@Controller('typing')
export class TypingIndicatorController {
  constructor(private readonly typingService: TypingIndicatorService) {}

  @Post('start')
  async startTyping(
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
    await this.typingService.startTyping(dto);
    return { success: true };
  }

  @Post('stop')
  async stopTyping(@Body() dto: { conversationId: string; userId: string }) {
    if (!dto?.conversationId || !dto?.userId) {
      throw new BadRequestException('conversationId and userId are required');
    }
    await this.typingService.stopTyping(dto);
    return { success: true };
  }

  @Get(':conversationId')
  async getTypingUsers(@Param('conversationId') conversationId: string) {
    return this.typingService.getTypingUsers(conversationId);
  }
}
