import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { ClinicStaffService } from './clinic_staff.service';
import { ClinicStaffRepository } from './clinic_staff.repository';

@Injectable()
export class StaffLeaveScheduler {
  private readonly logger = new Logger(StaffLeaveScheduler.name);

  constructor(
    private readonly staffService: ClinicStaffService,
    private readonly staffRepository: ClinicStaffRepository,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Triggered by pg-boss cron every day at 1am: revert staff status to ACTIVE if leave ended
   */
  @OnEvent('cron.staff.leave-reset')
  async handleLeaveEndStatusReset() {
    this.logger.log('Running daily leave status reset...');
    try {
      // Leave approved in advance that starts today: the staff member is now on leave.
      const started = await this.dataSource.query(
        `UPDATE clinic_staff s SET status = 'ON_LEAVE'
          WHERE s.status = 'ACTIVE'
            AND EXISTS (SELECT 1 FROM staff_leave l
                         WHERE l.staff_id = s.id AND l.status = 'APPROVED'
                           AND l."startDate" <= now() AND l."endDate" >= now())
          RETURNING s.id`,
      );
      const startedCount = Array.isArray(started?.[0]) ? started[0].length : (started?.length ?? 0);
      if (startedCount) this.logger.log(`${startedCount} staff member(s) went on leave today.`);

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
