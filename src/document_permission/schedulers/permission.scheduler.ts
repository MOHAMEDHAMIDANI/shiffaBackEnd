import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DocumentPermissionService } from '../document_permission.service';

@Injectable()
export class PermissionScheduler {
  private readonly logger = new Logger(PermissionScheduler.name);

  constructor(private readonly permissionService: DocumentPermissionService) {}

  @Cron('*/5 * * * *')
  async cleanupExpiredPermissions(): Promise<void> {
    const count = await this.permissionService.cleanupExpiredPermissions();
    if (count > 0) {
      this.logger.log(`Cleaned up ${count} expired permissions`);
    }
  }
}
