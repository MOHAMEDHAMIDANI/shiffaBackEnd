import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionPrintConfigEntity } from './entity/prescription_print_config.entity';
import { PrescriptionPrintConfigFieldEntity } from './entity/prescription_print_config_field.entity';
import { CreatePrescriptionPrintConfigDto } from './dto/create-print-config.dto';
import { UpdatePrescriptionPrintConfigDto } from './dto/update-print-config.dto';

@Injectable()
export class PrescriptionPrintConfigRepository {
  constructor(
    @InjectRepository(PrescriptionPrintConfigEntity)
    private readonly configRepo: Repository<PrescriptionPrintConfigEntity>,
    @InjectRepository(PrescriptionPrintConfigFieldEntity)
    private readonly fieldRepo: Repository<PrescriptionPrintConfigFieldEntity>,
  ) {}

  async findByDoctor(
    doctorId: string,
  ): Promise<PrescriptionPrintConfigEntity | null> {
    return this.configRepo.findOne({
      where: { doctorId, isActive: true },
      relations: ['fields'],
    });
  }

  async create(
    dto: CreatePrescriptionPrintConfigDto,
  ): Promise<PrescriptionPrintConfigEntity> {
    const config = this.configRepo.create({
      doctorId: dto.doctorId,
      clinicId: dto.clinicId,
      isActive: true,
      primaryColor: dto.primaryColor ?? null,
      secondaryColor: dto.secondaryColor ?? null,
      showLogo: dto.showLogo ?? true,
    });
    const saved = await this.configRepo.save(config);

    if (dto.fields && dto.fields.length > 0) {
      const fieldEntities = dto.fields.map((f) =>
        this.fieldRepo.create({
          configId: saved.id,
          fieldKey: f.fieldKey,
          isVisible: f.isVisible,
        }),
      );
      await this.fieldRepo.save(fieldEntities);
    }

    return this.configRepo.findOne({
      where: { id: saved.id },
      relations: ['fields'],
    });
  }

  async update(
    id: string,
    dto: UpdatePrescriptionPrintConfigDto,
  ): Promise<PrescriptionPrintConfigEntity> {
    const existing = await this.configRepo.findOne({
      where: { id },
      relations: ['fields'],
    });
    if (!existing) throw new NotFoundException('Print config not found');

    // Update branding fields if provided
    if (dto.primaryColor !== undefined)
      existing.primaryColor = dto.primaryColor;
    if (dto.secondaryColor !== undefined)
      existing.secondaryColor = dto.secondaryColor;
    if (dto.showLogo !== undefined) existing.showLogo = dto.showLogo;
    await this.configRepo.save(existing);

    if (dto.fields !== undefined) {
      // Upsert fields: delete existing, insert new
      await this.fieldRepo.delete({ configId: id });
      if (dto.fields.length > 0) {
        const fieldEntities = dto.fields.map((f) =>
          this.fieldRepo.create({
            configId: id,
            fieldKey: f.fieldKey,
            isVisible: f.isVisible,
          }),
        );
        await this.fieldRepo.save(fieldEntities);
      }
    }

    return this.configRepo.findOne({ where: { id }, relations: ['fields'] });
  }

  async remove(id: string): Promise<void> {
    const existing = await this.configRepo.findOne({ where: { id } });
    if (!existing) throw new NotFoundException('Print config not found');
    existing.isActive = false;
    await this.configRepo.save(existing);
  }
}
