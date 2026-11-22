import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { sanitizeRichHtml } from 'src/common/html/sanitize-rich-html';
import { htmlToPlainText } from 'src/common/pdf/rich-text';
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
    const t = await this.templateRepo.findOne({
      where: { id, clinicId, isActive: true },
    });
    if (!t) throw new NotFoundException('Template not found');
    return t;
  }

  async create(
    clinicId: string,
    dto: CreateReportTemplateDto,
  ): Promise<ReportTemplateEntity> {
    const { clinicId: _ignored, id: _id, ...data } = this.clean(dto);
    const template = this.templateRepo.create({
      templateSchema: [],
      ...(data as Partial<ReportTemplateEntity>),
      findingsBase: data.findingsBase ?? '',
      clinicId,
    });
    return this.templateRepo.save(template);
  }

  async update(
    id: string,
    clinicId: string,
    dto: UpdateReportTemplateDto,
  ): Promise<ReportTemplateEntity> {
    const { clinicId: _ignored, id: _id, ...data } = this.clean(dto);
    await this.findOne(id, clinicId);
    await this.templateRepo.update({ id, clinicId }, data);
    return this.findOne(id, clinicId);
  }

  /** Sanitize the rich body and keep the legacy plain-text base in step. */
  private clean(dto: any): any {
    const out: any = { ...dto };
    if (out.bodyHtml !== undefined) {
      try {
        out.bodyHtml = sanitizeRichHtml(out.bodyHtml) || null;
      } catch (e: any) {
        throw new BadRequestException(e.message);
      }
      if (!out.findingsBase) out.findingsBase = out.bodyHtml ? htmlToPlainText(out.bodyHtml) : '';
    }
    if (out.templateSchema === undefined) delete out.templateSchema;
    return out;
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
