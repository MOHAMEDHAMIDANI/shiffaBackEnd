import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** An exam a radiology center offers (catalog used for booking, worklist and billing). */
@Entity('radiology_exam')
@Index('IDX_radiology_exam_clinic', ['clinicId', 'isActive'])
export class RadiologyExamEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  code: string | null;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  /** radiology_modality value */
  @Column({ type: 'varchar', length: 30 })
  modality: string;

  @Column({ type: 'varchar', length: 150, name: 'body_region', nullable: true })
  bodyRegion: string | null;

  @Column({ type: 'boolean', default: false })
  contrast: boolean;

  /** Room time the exam takes; slots are computed with it. */
  @Column({ type: 'int', name: 'duration_min', default: 15 })
  durationMin: number;

  /** Shown to the patient when booking (fasting, full bladder...). */
  @Column({ type: 'text', name: 'preparation_text', nullable: true })
  preparationText: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: { to: (v) => v, from: (v) => (v === null || v === undefined ? null : Number(v)) } })
  price: number | null;

  @Column({ type: 'uuid', name: 'price_list_item_id', nullable: true })
  priceListItemId: string | null;

  @Column({ type: 'boolean', name: 'online_bookable', default: true })
  onlineBookable: boolean;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
