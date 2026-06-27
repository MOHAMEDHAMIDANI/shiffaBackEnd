import { Column, Entity, Index } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';

@Entity('billing_corporate_account')
@Index(['clinicId'])
export class CorporateAccountEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    name: 'discount_pct',
    default: 0,
  })
  discountPct: number;

  @Column({
    type: 'varchar',
    length: 100,
    name: 'contact_email',
    nullable: true,
  })
  contactEmail: string | null;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'contact_phone',
    nullable: true,
  })
  contactPhone: string | null;

  @Column({ type: 'text', name: 'billing_address', nullable: true })
  billingAddress: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;
}
