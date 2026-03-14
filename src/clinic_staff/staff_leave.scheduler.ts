import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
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
   * Every day at 1am: revert staff status to ACTIVE if leave ended
   */
  @Cron(CronExpression.EVERY_DAY_AT_1AM)
  async handleLeaveEndStatusReset() {
    this.logger.log('Running daily leave status reset...');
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
  }
}
