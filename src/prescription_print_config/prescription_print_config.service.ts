import { Injectable } from '@nestjs/common';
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
  constructor(
    private readonly repository: PrescriptionPrintConfigRepository,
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
   * Returns the effective print config for a doctor.
   * Falls back to system defaults (all fields visible) when no config exists.
   */
  async findEffectiveConfig(doctorId: string): Promise<ResolvedPrintConfig> {
    const config = await this.repository.findByDoctor(doctorId);
    if (!config) return DEFAULT_PRINT_CONFIG;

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
    };
  }
}
