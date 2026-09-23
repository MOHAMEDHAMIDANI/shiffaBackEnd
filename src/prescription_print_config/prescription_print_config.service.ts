import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PrescriptionPrintConfigRepository } from './prescription_print_config.repository';
import { CreatePrescriptionPrintConfigDto } from './dto/create-print-config.dto';
import { UpdatePrescriptionPrintConfigDto } from './dto/update-print-config.dto';
import {
  ALL_PRINT_FIELDS,
  PrintFieldKey,
} from './entity/prescription_print_config_field.entity';

/**
 * Resolved config passed into the PDF service.
 * fieldMap[key] = true  → draw the section
 * fieldMap[key] = false → skip the section
 */
export interface ResolvedPrintConfig {
  fieldMap: Record<PrintFieldKey, boolean>;
  primaryColor?: string;
  secondaryColor?: string;
  /** If true, show the clinic/branch logo (fetched from clinic table). Default true. */
  showLogo: boolean;
  /** Uploaded logo URL from the template. When present, overrides clinic.logoImageUrl. */
  logoUrl?: string;
  /** Clinic or branch fallback logo URL. */
  clinicLogoUrl?: string;
  /** Body font family: 'Helvetica' | 'Times-Roman' | 'Courier'. Default: Helvetica. */
  fontFamily?: string;
  /** Logo placement: 'logo-right' | 'logo-left' | 'logo-center' | 'no-logo'. Default: logo-right. */
  headerLayout?: string;
  /** Custom footer line appended after the standard reference/timestamp row. */
  footerText?: string;
  /** Full-page letterhead background image URL. Rendered at 15% opacity. */
  letterheadImageUrl?: string;
  /** Additional top margin clearance in mm (for pre-printed stationery). */
  headerMarginTop?: number;
  /** Additional bottom margin clearance in mm (for pre-printed stationery footer). */
  footerMarginBottom?: number;
}

/** System defaults: every field visible, logo shown */
export const DEFAULT_PRINT_CONFIG: ResolvedPrintConfig = {
  fieldMap: Object.fromEntries(
    ALL_PRINT_FIELDS.map((k) => [k, true]),
  ) as Record<PrintFieldKey, boolean>,
  showLogo: true,
};

@Injectable()
export class PrescriptionPrintConfigService {
  private readonly logger = new Logger(PrescriptionPrintConfigService.name);

  constructor(
    private readonly repository: PrescriptionPrintConfigRepository,
    private readonly dataSource: DataSource,
  ) {}

  async create(dto: CreatePrescriptionPrintConfigDto) {
    return this.repository.create(dto);
  }

  async findByDoctor(doctorId: string) {
    return this.repository.findByDoctor(doctorId);
  }

  async update(id: string, dto: UpdatePrescriptionPrintConfigDto) {
    return this.repository.update(id, dto);
  }

  async remove(id: string) {
    return this.repository.remove(id);
  }

  /**
   * Resolves the clinic or branch logo for a doctor.
   * Checks primary branch logo -> clinic logo -> associations -> solo clinic.
   */
  async resolveClinicLogo(doctorId: string): Promise<string | null> {
    try {
      const doctorRepo = this.dataSource.getRepository('DoctorEntity');
      const doc = await doctorRepo.findOne({
        where: [{ id: doctorId }, { userId: doctorId }],
        relations: [
          'primaryBranch',
          'primaryBranch.clinic',
          'associations',
          'associations.branch',
          'associations.branch.clinic',
        ],
      });

      if (!doc) return null;

      // 1. Primary branch logo
      if (doc.primaryBranch?.logoImageUrl) {
        return doc.primaryBranch.logoImageUrl;
      }
      // 2. Primary branch clinic logo
      if (doc.primaryBranch?.clinic?.logoImageUrl) {
        return doc.primaryBranch.clinic.logoImageUrl;
      }
      // 3. Branch associations
      for (const assoc of doc.associations || []) {
        if (assoc.branch?.logoImageUrl) return assoc.branch.logoImageUrl;
        if (assoc.branch?.clinic?.logoImageUrl) return assoc.branch.clinic.logoImageUrl;
      }

      // 4. Solo doctor clinic check
      const clinicRepo = this.dataSource.getRepository('ClinicEntity');
      const soloClinic = await clinicRepo.findOne({
        where: [
          { soloDoctorUserId: doc.userId },
          { soloDoctorUserId: doc.id },
          { ownerId: doc.userId },
        ],
      });
      if (soloClinic?.logoImageUrl) {
        return soloClinic.logoImageUrl;
      }

      return null;
    } catch (err: any) {
      this.logger.warn(`Could not resolve clinic logo for doctor ${doctorId}: ${err.message}`);
      return null;
    }
  }

  /**
   * Returns the effective print config for a doctor.
   * Falls back to system defaults and clinic logo when custom overrides are absent.
   */
  async findEffectiveConfig(doctorId: string): Promise<ResolvedPrintConfig> {
    const config = await this.repository.findByDoctor(doctorId);
    const clinicLogoUrl = await this.resolveClinicLogo(doctorId);
    const effectiveLogo = config?.logoUrl || clinicLogoUrl || undefined;

    if (!config) {
      return {
        ...DEFAULT_PRINT_CONFIG,
        logoUrl: effectiveLogo,
        clinicLogoUrl: clinicLogoUrl || undefined,
      };
    }

    // Build fieldMap: start with all true, then apply doctor overrides
    const fieldMap = { ...DEFAULT_PRINT_CONFIG.fieldMap };
    for (const field of config.fields ?? []) {
      fieldMap[field.fieldKey] = field.isVisible;
    }

    return {
      fieldMap,
      primaryColor: config.primaryColor,
      secondaryColor: config.secondaryColor,
      showLogo: config.showLogo ?? true,
      logoUrl: effectiveLogo,
      clinicLogoUrl: clinicLogoUrl || undefined,
      fontFamily: config.fontFamily ?? undefined,
      headerLayout: config.headerLayout ?? undefined,
      footerText: config.footerText ?? undefined,
      letterheadImageUrl: config.letterheadImageUrl ?? undefined,
      headerMarginTop: config.headerMarginTop ?? 0,
      footerMarginBottom: config.footerMarginBottom ?? 0,
    };
  }
}
