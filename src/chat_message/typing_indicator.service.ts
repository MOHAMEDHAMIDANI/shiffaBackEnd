import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, MoreThan, Repository } from 'typeorm';
import { OnEvent, EventEmitter2 } from '@nestjs/event-emitter';
import { TypingIndicatorEntity } from './entity/typing_indicator.entity';
import { OnModuleInit, OnModuleDestroy } from '@nestjs/common';

@Injectable()
export class TypingIndicatorService implements OnModuleInit, OnModuleDestroy {
  private cleanupInterval: NodeJS.Timeout;

  constructor(
    @InjectRepository(TypingIndicatorEntity)
    private readonly typingRepo: Repository<TypingIndicatorEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  onModuleInit() {
    // Run memory cleanup every 5 seconds without spamming the db queue
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpired().catch((err) => console.error(err));
    }, 5000);
  }

  onModuleDestroy() {
    if (this.cleanupInterval) clearInterval(this.cleanupInterval);
  }

  async startTyping(params: {
    conversationId: string;
    userId: string;
    userType: string;
    userName?: string;
  }): Promise<void> {
    const expiresAt = new Date(Date.now() + 5000);

    const existing = await this.typingRepo.findOne({
      where: { conversationId: params.conversationId, userId: params.userId },
    });

    if (existing) {
      existing.expiresAt = expiresAt;
      await this.typingRepo.save(existing);
    } else {
      const typing = this.typingRepo.create({
        conversationId: params.conversationId,
        userId: params.userId,
        userType: params.userType,
        userName: params.userName,
        expiresAt,
      });
      await this.typingRepo.save(typing);
    }

    this.eventEmitter.emit('typing.started', {
      conversationId: params.conversationId,
      userId: params.userId,
      userName: params.userName,
    });
  }

  async stopTyping(params: {
    conversationId: string;
    userId: string;
  }): Promise<void> {
    await this.typingRepo.delete({
      conversationId: params.conversationId,
      userId: params.userId,
    });

    this.eventEmitter.emit('typing.stopped', {
      conversationId: params.conversationId,
      userId: params.userId,
    });
  }

  async getTypingUsers(conversationId: string) {
    return this.typingRepo.find({
      where: {
        conversationId,
        expiresAt: MoreThan(new Date()),
      },
    });
  }

  async cleanupExpired(): Promise<void> {
    await this.typingRepo.delete({
      expiresAt: LessThan(new Date()),
    });
  }
}
