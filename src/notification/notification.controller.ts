import {
  Controller,
  Get,
  Patch,
  Put,
  Post,
  Delete,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/auth.guard';
import { notification_category } from 'src/common/enum/all.enum';
import { NotificationService } from './services/notification.service';
import { NotificationPreferenceService } from './services/notification-preference.service';
import { NotificationOrchestrator } from './services/notification-orchestrator.service';
import { UserDeviceRepository } from './repositories/user-device.repository';
import { NotificationQuietHoursEntity } from './entity/notification-quiet-hours.entity';
import { ListNotificationsQueryDto } from './dto/list-notifications-query.dto';
import { UpdatePreferencesDto } from './dto/notification-preference.dto';
import { UpdateQuietHoursDto } from './dto/quiet-hours.dto';
import { RegisterDeviceDto } from './dto/register-device.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

@Controller('notifications')
@UseGuards(AuthGuard)
export class NotificationController {
  constructor(
    private readonly notificationService: NotificationService,
    private readonly preferenceService: NotificationPreferenceService,
    private readonly orchestrator: NotificationOrchestrator,
    private readonly deviceRepo: UserDeviceRepository,
    @InjectRepository(NotificationQuietHoursEntity)
    private readonly quietHoursRepo: Repository<NotificationQuietHoursEntity>,
  ) {}

  // ==================== Notifications ====================

  @Get()
  async list(@Req() req: Request, @Query() query: ListNotificationsQueryDto) {
    return this.notificationService.list(req.user!.sub, query);
  }

  @Get('unread-count')
  async getUnreadCount(@Req() req: Request) {
    return this.notificationService.getUnreadCount(req.user!.sub);
  }

  @Patch(':id/read')
  async markRead(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.notificationService.markRead(id, req.user!.sub);
  }

  @Patch('read-all')
  async markAllRead(
    @Req() req: Request,
    @Body('category') category?: notification_category,
  ) {
    return this.notificationService.markAllRead(req.user!.sub, category);
  }

  @Delete(':id')
  async dismiss(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.notificationService.dismiss(id, req.user!.sub);
    return { success: true };
  }

  // ==================== Preferences ====================

  @Get('preferences')
  async getPreferences(@Req() req: Request) {
    return this.preferenceService.getAllForUser(req.user!.sub);
  }

  @Put('preferences')
  async updatePreferences(
    @Req() req: Request,
    @Body() dto: UpdatePreferencesDto,
  ) {
    return this.preferenceService.updatePreferences(
      req.user!.sub,
      dto.preferences,
    );
  }

  // ==================== Quiet Hours ====================

  @Get('quiet-hours')
  async getQuietHours(@Req() req: Request) {
    const userId = req.user!.sub;
    let qh = await this.quietHoursRepo.findOne({ where: { userId } });
    if (!qh) {
      // Return defaults without persisting
      return {
        enabled: false,
        startTime: '22:00',
        endTime: '07:00',
        timezone: 'Africa/Algiers',
        dndUntil: null,
      };
    }
    return qh;
  }

  @Put('quiet-hours')
  async updateQuietHours(
    @Req() req: Request,
    @Body() dto: UpdateQuietHoursDto,
  ) {
    const userId = req.user!.sub;
    let qh = await this.quietHoursRepo.findOne({ where: { userId } });

    if (!qh) {
      qh = this.quietHoursRepo.create({
        userId,
        enabled: dto.enabled ?? false,
        startTime: dto.startTime || '22:00',
        endTime: dto.endTime || '07:00',
        timezone: dto.timezone || 'Africa/Algiers',
        dndUntil: dto.dndUntil ? new Date(dto.dndUntil) : null,
      });
    } else {
      if (dto.enabled !== undefined) qh.enabled = dto.enabled;
      if (dto.startTime) qh.startTime = dto.startTime;
      if (dto.endTime) qh.endTime = dto.endTime;
      if (dto.timezone) qh.timezone = dto.timezone;
      if (dto.dndUntil !== undefined) {
        qh.dndUntil = dto.dndUntil ? new Date(dto.dndUntil) : null;
      }
    }

    return this.quietHoursRepo.save(qh);
  }

  // ==================== Devices ====================

  @Post('devices')
  async registerDevice(@Req() req: Request, @Body() dto: RegisterDeviceDto) {
    return this.deviceRepo.register(req.user!.sub, dto);
  }

  @Get('devices')
  async listDevices(@Req() req: Request) {
    return this.deviceRepo.findAllByUser(req.user!.sub);
  }

  @Delete('devices/:id')
  async unregisterDevice(
    @Req() req: Request,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.deviceRepo.unregister(req.user!.sub, id);
    return { success: true };
  }

  // ==================== Test (Dev Only) ====================

  @Post('test')
  async testNotification(
    @Req() req: Request,
    @Body()
    body: {
      title?: string;
      message?: string;
      category?: string;
      channels?: string[];
    },
  ) {
    const userId = req.user!.sub;
    const channels = (body.channels || ['IN_APP', 'EMAIL']).map(
      (c) => c as any,
    );

    await this.orchestrator.dispatch({
      type: 'test.notification',
      category:
        (body.category as notification_category) ||
        notification_category.GENERAL_ALERT,
      recipientIds: [userId],
      channels,
      title: body.title || '🔔 Test Notification',
      message:
        body.message ||
        'This is a test notification from Shiffa. If you received this, notifications are working!',
      data: { test: true, timestamp: new Date().toISOString() },
      groupKey: `test:${userId}:${Date.now()}`,
    });

    return {
      success: true,
      message: `Test notification dispatched to channels: ${channels.join(', ')}`,
    };
  }
}
