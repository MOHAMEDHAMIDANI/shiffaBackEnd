import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { radiology_modality } from 'src/common/enum/all.enum';

export interface TemplateField {
  id: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean';
  default?: string | number | boolean;
  options?: string[]; // for 'select' type
  required?: boolean;
}

@Entity('report_template')
@Index(['clinicId', 'modalityType'])
export class ReportTemplateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string; // e.g. "Normal Chest X-ray"

  @Column({
    type: 'enum',
    enum: radiology_modality,
    name: 'modality_type',
    nullable: true,
  })
  modalityType: radiology_modality | null; // null = all modalities

  /**
   * JSON array of fill-in-the-blank field definitions.
   * Example:
   * [
   *   { id: "organ", label: "Organ", type: "text", default: "Lungs" },
   *   { id: "laterality", label: "Side", type: "select", options: ["Left","Right","Bilateral"] },
   *   { id: "size", label: "Size (cm)", type: "number" }
   * ]
   */
  @Column({ type: 'jsonb', name: 'template_schema', default: [] })
  templateSchema: TemplateField[];

  @Column({ type: 'text', name: 'findings_base' })
  findingsBase: string; // rich-text base with {{field_id}} placeholders

  @Column({ type: 'text', name: 'impression_base', nullable: true })
  impressionBase: string | null;

  /** Rich template (TipTap HTML with {{field}} placeholders) inserted in the report editor. */
  @Column({ type: 'text', name: 'body_html', nullable: true })
  bodyHtml: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
