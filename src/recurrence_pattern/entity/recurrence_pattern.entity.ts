import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity('recurrence_pattern')
export class RecurrencePatternEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  frequency: string;

  @Column({ type: 'int', default: 1 })
  interval: number;

  @Column({ type: 'int', nullable: true })
  count: number;

  @Column({ type: 'date', nullable: true })
  untilDate: Date;

  @Column({ type: 'int', array: true, default: () => "'{}'" })
  weekdays: number[];

  @Column({ type: 'int', nullable: true })
  monthDay: number;

  @Column({ type: 'int', nullable: true })
  bySetPos: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
