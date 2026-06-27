import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Equal } from 'typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import {
  prescription_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import * as dayjs from 'dayjs';

@Injectable()
export class PrescriptionExpiryScheduler {
  private readonly logger = new Logger(PrescriptionExpiryScheduler.name);

  constructor(
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  /**
   * Triggered by pg-boss cron daily at midnight.
   * Checks for prescriptions expiring in exactly 7 days.
   */
  @OnEvent('cron.prescription.notify-expiry')
  async handleExpiryWarnings() {
    this.logger.debug('Running prescription expiry check...');

    const in7Days = dayjs().add(7, 'days').format('YYYY-MM-DD');

    const prescriptions = await this.prescriptionRepo.find({
      where: {
        status: prescription_status.ACTIVE,
        expiryDate: Equal(in7Days as any),
      },
      relations: ['user', 'doctor', 'doctor.user'],
    });

    for (const prescription of prescriptions) {
      this.logger.log(
        `Dispatching expiry warning for prescription ${prescription.prescriptionNumber} to user ${prescription.userId}`,
      );

      this.eventEmitter.emit('prescription.expiring', {
        eventName: 'prescription.expiring',
        prescriptionId: prescription.id,
        userId: prescription.userId,
        doctorId: prescription.doctorId,
        channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
        context: {
          patientName: prescription.user
            ? `${prescription.user.firstName} ${prescription.user.lastName}`
            : 'Patient',
          doctorName: prescription.doctor?.user
            ? `${prescription.doctor.user.firstName} ${prescription.doctor.user.lastName}`
            : 'Doctor',
          expiryDate: in7Days,
          prescriptionNumber: prescription.prescriptionNumber,
        },
        data: {
          prescriptionId: prescription.id,
          expiryDate: in7Days,
        },
      });
    }
  }
}
