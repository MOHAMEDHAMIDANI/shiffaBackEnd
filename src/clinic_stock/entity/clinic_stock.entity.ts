import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { stock_status } from 'src/common/enum/all.enum';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
@Entity('clinic_stock')
export class ClinicStockEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  @Column({ type: 'varchar', length: 255 })
  itemName: string;

  @Column({ type: 'int', default: 0 })
  @Index()
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ name: 'category_id', nullable: true })
  categoryId: string;

  @Column({ type: 'int', default: 0 })
  @Index()
  threshold: number;

  @Column({ type: 'enum', enum: stock_status, default: stock_status.IN_STOCK })
  @Index()
  status: stock_status;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  unitCost: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}