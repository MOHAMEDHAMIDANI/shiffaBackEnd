import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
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
    private readonly dataSource: DataSource,
  ) {}

  async findByDoctor(
    doctorId: string,
  ): Promise<PrescriptionPrintConfigEntity | null> {
    if (!doctorId) return null;

    let config = await this.configRepo.findOne({
      where: { doctorId },
      relations: ['fields'],
    });

    if (!config) {
      try {
        const doctorRepo = this.dataSource.getRepository('DoctorEntity');
        const doc = await doctorRepo.findOne({
          where: [{ id: doctorId }, { userId: doctorId }],
        });
        if (doc) {
          const alternateId = doc.id === doctorId ? doc.userId : doc.id;
          if (alternateId) {
            config = await this.configRepo.findOne({
              where: { doctorId: alternateId },
              relations: ['fields'],
            });
          }
        }
      } catch {
        /* fallback lookup */
      }
    }

    return config;
  }

  /**
   * Upserts the print configuration for a doctor.
   * If a config already exists for the doctorId, updates it in-place to avoid
   * duplicate key violations on the unique doctorId constraint.
   */
  async create(
    dto: CreatePrescriptionPrintConfigDto,
  ): Promise<PrescriptionPrintConfigEntity> {
    // 1. Check if a config record already exists for this doctor
    const existing = await this.findByDoctor(dto.doctorId);

    if (existing) {
      existing.isActive = true;
      if (dto.clinicId !== undefined) existing.clinicId = dto.clinicId;
      if (dto.primaryColor !== undefined)
        existing.primaryColor = dto.primaryColor ?? null;
      if (dto.secondaryColor !== undefined)
        existing.secondaryColor = dto.secondaryColor ?? null;
      if (dto.showLogo !== undefined) existing.showLogo = dto.showLogo ?? true;
      if (dto.logoUrl !== undefined) existing.logoUrl = dto.logoUrl ?? null;
      if (dto.fontFamily !== undefined)
        existing.fontFamily = dto.fontFamily ?? null;
      if (dto.headerLayout !== undefined)
        existing.headerLayout = dto.headerLayout ?? null;
      if (dto.footerText !== undefined)
        existing.footerText = dto.footerText ?? null;
      if (dto.letterheadImageUrl !== undefined)
        existing.letterheadImageUrl = dto.letterheadImageUrl ?? null;
      if (dto.headerMarginTop !== undefined)
        existing.headerMarginTop = dto.headerMarginTop ?? 0;
      if (dto.footerMarginBottom !== undefined)
        existing.footerMarginBottom = dto.footerMarginBottom ?? 0;

      const saved = await this.configRepo.save(existing);

      if (dto.fields !== undefined) {
        await this.fieldRepo.delete({ configId: saved.id });
        if (dto.fields.length > 0) {
          const fieldEntities = dto.fields.map((f) =>
            this.fieldRepo.create({
              configId: saved.id,
              fieldKey: f.fieldKey,
              isVisible: f.isVisible,
            }),
          );
          await this.fieldRepo.save(fieldEntities);
        }
      }

      return (await this.configRepo.findOne({
        where: { id: saved.id },
        relations: ['fields'],
      })) as PrescriptionPrintConfigEntity;
    }

    // 2. Otherwise insert a new record
    const config = this.configRepo.create({
      doctorId: dto.doctorId,
      clinicId: dto.clinicId,
      isActive: true,
      primaryColor: dto.primaryColor ?? null,
      secondaryColor: dto.secondaryColor ?? null,
      showLogo: dto.showLogo ?? true,
      logoUrl: dto.logoUrl ?? null,
      fontFamily: dto.fontFamily ?? null,
      headerLayout: dto.headerLayout ?? null,
      footerText: dto.footerText ?? null,
      letterheadImageUrl: dto.letterheadImageUrl ?? null,
      headerMarginTop: dto.headerMarginTop ?? 0,
      footerMarginBottom: dto.footerMarginBottom ?? 0,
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

    return (await this.configRepo.findOne({
      where: { id: saved.id },
      relations: ['fields'],
    })) as PrescriptionPrintConfigEntity;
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
    if (dto.logoUrl !== undefined) existing.logoUrl = dto.logoUrl ?? null;
    if (dto.fontFamily !== undefined) existing.fontFamily = dto.fontFamily;
    if (dto.headerLayout !== undefined) existing.headerLayout = dto.headerLayout;
    if (dto.footerText !== undefined) existing.footerText = dto.footerText;
    if (dto.letterheadImageUrl !== undefined)
      existing.letterheadImageUrl = dto.letterheadImageUrl ?? null;
    if (dto.headerMarginTop !== undefined)
      existing.headerMarginTop = dto.headerMarginTop ?? 0;
    if (dto.footerMarginBottom !== undefined)
      existing.footerMarginBottom = dto.footerMarginBottom ?? 0;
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
    await this.fieldRepo.delete({ configId: id });
    await this.configRepo.delete({ id });
  }
}
