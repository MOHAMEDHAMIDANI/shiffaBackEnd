import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DocumentPermissionService } from '../document_permission.service';

@Injectable()
export class PermissionScheduler {
  private readonly logger = new Logger(PermissionScheduler.name);

  constructor(private readonly permissionService: DocumentPermissionService) {}

  @OnEvent('cron.permission.cleanup')
  async cleanupExpiredPermissions(): Promise<void> {
    try {
      const count = await this.permissionService.cleanupExpiredPermissions();
      if (count > 0) {
        this.logger.log(`Cleaned up ${count} expired permissions`);
      }
    } catch (error) {
      this.logger.error(
        `Failed to cleanup expired permissions: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }
}
