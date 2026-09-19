import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { catalog_item_type } from 'src/common/enum/all.enum';

@Entity('medical_catalog')
@Index(['type', 'isActive'])
@Index(['type', 'codeSystem', 'code'], {
  unique: true,
  where: '"code" IS NOT NULL',
})
export class MedicalCatalogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({
    type: 'enum',
    enum: catalog_item_type,
    enumName: 'catalog_item_type_enum',
  })
  @Index()
  type: catalog_item_type;

  @Column({ type: 'varchar', length: 50, nullable: true })
  code: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true, name: 'code_system' })
  codeSystem: string | null;

  @Column({ type: 'text' })
  @Index()
  labelFr: string;

  @Column({ type: 'text', nullable: true })
  labelAr: string | null;

  @Column({ type: 'text', nullable: true })
  labelEn: string | null;

  @Column({ type: 'jsonb', nullable: true, default: () => "'[]'" })
  synonyms: string[];

  @Column({ type: 'jsonb', nullable: true, default: () => "'{}'" })
  payload: Record<string, any>;

  @Column({ type: 'varchar', length: 100, nullable: true })
  category: string | null;

  @Column({ type: 'enum', enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' })
  status: string;

  @Column({ type: 'boolean', default: true })
  @Index()
  isActive: boolean;

  @Column({ type: 'text', nullable: true, name: 'search_text' })
  searchText: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
