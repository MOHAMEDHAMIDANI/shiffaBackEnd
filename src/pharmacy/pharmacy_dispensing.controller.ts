import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Req,
  Body,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { PharmacyStockService } from './pharmacy_stock.service';
import { Roles } from 'src/common/decorators/roles.decorator';
import {
  dispensing_status,
  prescription_status,
  role_type,
} from 'src/common/enum/all.enum';
import { isPrescriptionDispensable } from 'src/prescription/prescription-status.util';
import { Public } from 'src/common/decorators/public.decorator';

@Controller('pharmacy-dispensing')
@Roles(role_type.PHARMACY_OWNER, role_type.PHARMACIST)
export class PharmacyDispensingController {
  constructor(
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    @InjectRepository(PrescriptionItemEntity)
    private readonly prescriptionItemRepo: Repository<PrescriptionItemEntity>,
    @InjectRepository(PatientEntity)
    private readonly patientRepo: Repository<PatientEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepo: Repository<UserEntity>,
    private readonly stockService: PharmacyStockService,
  ) {}

  /**
   * Search for a patient's prescriptions by patient ID (NIN) or phone number.
   * This allows any registered pharmacy to fulfill prescriptions.
   */
  @Get('search-patient-prescriptions')
  async searchPatientPrescriptions(
    @Query('email') email?: string,
    @Query('phone') phone?: string,
    @Query('name') name?: string,
  ) {
    if (!email && !phone && !name) {
      throw new BadRequestException(
        'Must provide either email, phone or name to search for patient prescriptions',
      );
    }

    let user: UserEntity | null = null;

    if (email) {
      user = await this.userRepo.findOne({ where: { email } });
    } else if (phone) {
      user = await this.userRepo.findOne({ where: { phoneNumber: phone } });
    } else if (name) {
      user = await this.userRepo
        .createQueryBuilder('user')
        .where("CONCAT(user.firstName, ' ', user.lastName) ILIKE :name", {
          name: `%${name}%`,
        })
        .getOne();
    }

    if (!user) {
      return [];
    }

    // Find all prescriptions for this user
    return this.prescriptionRepo.find({
      where: { userId: user.id },
      relations: ['items', 'doctor', 'doctor.user', 'user'],
      order: { prescriptionDate: 'DESC' },
    });
  }

  /**
   * Dispense a prescription and deduct from the pharmacy's local stock.
   */
  @Put(':prescriptionId/dispense')
  async dispensePrescription(
    @Param('prescriptionId') prescriptionId: string,
    @Req() req: any,
    @Body()
    body: {
      pharmacyId: string;
      branchId: string;
      itemsDispensed: {
        itemId: string;
        medicationId?: string;
        medicationName: string;
        quantity: number;
      }[];
    },
  ) {
    const prescription = await this.prescriptionRepo.findOne({
      where: { id: prescriptionId },
      relations: ['items'],
    });

    if (!prescription) {
      throw new NotFoundException(`Prescription ${prescriptionId} not found`);
    }

    if (!isPrescriptionDispensable(prescription.status)) {
      throw new BadRequestException(
        'Can only dispense active, finalized, refilled or partially filled prescriptions',
      );
    }

    // Deduct stock for each dispensed item
    for (const itemData of body.itemsDispensed) {
      const rxItem = prescription.items.find((i) => i.id === itemData.itemId);
      if (!rxItem) continue;
      if (rxItem.isDispensed) continue;

      const dispensedQty = Number(itemData.quantity ?? rxItem.quantity ?? 0);
      if (!Number.isFinite(dispensedQty) || dispensedQty <= 0) {
        throw new BadRequestException(
          `Invalid dispense quantity for item ${itemData.itemId}`,
        );
      }

      let stockEntry = null;
      if (itemData.medicationId) {
        stockEntry = await this.stockService.findByBranchAndMedicationId(
          body.branchId,
          itemData.medicationId,
        );
      }
      if (!stockEntry) {
        stockEntry = await this.stockService.findByBranchAndMedicationName(
          body.branchId,
          itemData.medicationName,
        );
      }

      if (stockEntry) {
        await this.stockService.deductStock(stockEntry.id, dispensedQty);
      }

      await this.prescriptionItemRepo.update(rxItem.id, {
        isDispensed: true,
        dispensedQty,
        dispensedAt: new Date(),
      });

      rxItem.isDispensed = true;
      rxItem.dispensedQty = dispensedQty;
      rxItem.dispensedAt = new Date();
    }

    // Re-read items so counts reflect DB state (avoids cascade null writes)
    const refreshedItems = await this.prescriptionItemRepo.find({
      where: { prescriptionId },
    });

    const allDispensed = refreshedItems.every((i) => i.isDispensed);
    const someDispensed = refreshedItems.some((i) => i.isDispensed);

    const prescriptionUpdate: Partial<PrescriptionEntity> = {
      dispensedBy: req.user.id,
    };

    if (allDispensed) {
      prescriptionUpdate.status = prescription_status.FILLED;
      prescriptionUpdate.dispensingStatus = dispensing_status.DISPENSED;
      prescriptionUpdate.isDispensed = true;
      prescriptionUpdate.dispensedAt = new Date();
    } else if (someDispensed) {
      prescriptionUpdate.status = prescription_status.PARTIALLY_FILLED;
      prescriptionUpdate.dispensingStatus =
        dispensing_status.PARTIALLY_DISPENSED;
    }

    await this.prescriptionRepo.update(prescriptionId, prescriptionUpdate);

    return this.prescriptionRepo.findOne({
      where: { id: prescriptionId },
      relations: ['items', 'doctor', 'doctor.user', 'user'],
    });
  }
}
