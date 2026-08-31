import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportTemplateEntity } from './entity/report_template.entity';
import {
  CreateReportTemplateDto,
  UpdateReportTemplateDto,
} from './dto/report_template.dto';

@Injectable()
export class ReportTemplateService {
  constructor(
    @InjectRepository(ReportTemplateEntity)
    private readonly templateRepo: Repository<ReportTemplateEntity>,
  ) {}

  async findAll(
    clinicId: string,
    modalityType?: string,
  ): Promise<ReportTemplateEntity[]> {
    const where: any = { clinicId, isActive: true };
    if (modalityType) where.modalityType = modalityType;
    return this.templateRepo.find({ where, order: { name: 'ASC' } });
  }

  async findOne(id: string, clinicId: string): Promise<ReportTemplateEntity> {
    return this.templateRepo.findOneOrFail({
      where: { id, clinicId, isActive: true },
    });
  }

  async create(
    clinicId: string,
    dto: CreateReportTemplateDto,
  ): Promise<ReportTemplateEntity> {
    const template = this.templateRepo.create({ ...dto, clinicId });
    return this.templateRepo.save(template);
  }

  async update(
    id: string,
    clinicId: string,
    dto: UpdateReportTemplateDto,
  ): Promise<ReportTemplateEntity> {
    await this.templateRepo.update({ id, clinicId }, dto);
    return this.findOne(id, clinicId);
  }

  async delete(id: string, clinicId: string): Promise<void> {
    await this.templateRepo.update({ id, clinicId }, { isActive: false });
  }

  /**
   * Applies field values to a template, returning ready-to-use findings/impression strings.
   *
   * Example: template.findingsBase = "The {{organ}} appears normal."
   * With values = { organ: "liver" } -> "The liver appears normal."
   */
  applyTemplate(
    template: ReportTemplateEntity,
    values: Record<string, string | number | boolean>,
  ): { findings: string; impression: string } {
    const replace = (text: string) =>
      text.replace(/\{\{(\w+)\}\}/g, (_, key) =>
        String(values[key] ?? `{{${key}}}`),
      );

    return {
      findings: replace(template.findingsBase),
      impression: template.impressionBase
        ? replace(template.impressionBase)
        : '',
    };
  }
}
