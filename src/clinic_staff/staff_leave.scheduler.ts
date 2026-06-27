import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { ClinicStaffService } from './clinic_staff.service';
import { ClinicStaffRepository } from './clinic_staff.repository';

@Injectable()
export class StaffLeaveScheduler {
  private readonly logger = new Logger(StaffLeaveScheduler.name);

  constructor(
    private readonly staffService: ClinicStaffService,
    private readonly staffRepository: ClinicStaffRepository,
  ) {}

  /**
   * Triggered by pg-boss cron every day at 1am: revert staff status to ACTIVE if leave ended
   */
  @OnEvent('cron.staff.leave-reset')
  async handleLeaveEndStatusReset() {
    this.logger.log('Running daily leave status reset...');
    try {
      const allStaff = await this.staffRepository.findAll();
      let changed = 0;
      for (const staff of allStaff) {
        if (staff.status === 'ON_LEAVE') {
          await this.staffService.revertStaffStatusIfLeaveEnded(staff.id);
          changed++;
        }
      }
      this.logger.log(
        `Checked ${allStaff.length} staff, processed ${changed} ON_LEAVE statuses.`,
      );
    } catch (error) {
      this.logger.error(
        `Leave status reset failed: ${error.message}`,
        error.stack,
      );
      throw error;
    }
  }
}
