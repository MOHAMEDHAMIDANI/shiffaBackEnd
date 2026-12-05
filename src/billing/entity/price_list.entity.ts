import { Column, Entity, Index } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';

@Entity('billing_price_list')
@Index(['clinicId', 'branchId'])
export class PriceListEntity extends BaseClinicScopedEntity {
  /** Nullable for clinic-wide pricing (not branch-specific) */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 200, name: 'service_name' })
  serviceName: string;

  @Column({ type: 'varchar', length: 50, name: 'service_code', nullable: true })
  serviceCode: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, name: 'unit_price' })
  unitPrice: number;

  @Column({ type: 'varchar', length: 10, default: 'DZD' })
  currency: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'modality_type',
    nullable: true,
  })
  modalityType: string | null; // e.g. 'MR', 'CT', 'CR' — for radiology price items

  @Column({ type: 'jsonb', nullable: true })
  consumables: ConsumableRef[] | null; // future: BOMs per exam

  /** Specialty catalog key the act belongs to (null = any). */
  @Column({ type: 'varchar', length: 60, nullable: true })
  specialty: string | null;

  /**
   * ACTIVE: confirmed by a billing manager. PROPOSED: created by a doctor from a consultation
   * because it was missing; usable at once, shown "proposé" until a manager confirms it.
   */
  @Column({ type: 'varchar', length: 12, default: 'ACTIVE' })
  status: 'ACTIVE' | 'PROPOSED';

  @Column({ type: 'uuid', name: 'proposed_by_id', nullable: true })
  proposedById: string | null;
}

export interface ConsumableRef {
  itemId: string;
  quantity: number;
}
