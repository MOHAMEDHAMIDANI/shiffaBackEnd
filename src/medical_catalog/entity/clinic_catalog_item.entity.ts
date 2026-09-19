import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  Unique,
} from 'typeorm';
import { catalog_item_type } from 'src/common/enum/all.enum';

@Entity('clinic_catalog_item')
@Index(['clinicId', 'type', 'isActive'])
@Unique(['clinicId', 'type', 'labelFr'])
export class ClinicCatalogItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  @Index()
  clinicId: string;

  @Column({ type: 'uuid', nullable: true })
  @Index()
  createdBy: string;

  @Column({
    type: 'enum',
    enum: catalog_item_type,
    enumName: 'catalog_item_type_enum',
  })
  type: catalog_item_type;

  @Column({ type: 'varchar', length: 50, nullable: true })
  code: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'code_system' })
  codeSystem: string | null;

  @Column({ type: 'text' })
  labelFr: string;

  @Column({ type: 'text', nullable: true })
  labelAr: string | null;

  @Column({ type: 'jsonb', nullable: true, default: () => "'[]'" })
  synonyms: string[];

  @Column({ type: 'jsonb', nullable: true, default: () => "'{}'" })
  payload: Record<string, any>;

  @Column({ type: 'varchar', length: 100, nullable: true })
  category: string | null;

  @Column({ type: 'boolean', default: true })
  @Index()
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  usageCount: number;

  @Column({ type: 'text', nullable: true, name: 'search_text' })
  searchText: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
