import { EventSeriesEntity } from 'src/event_series/entity/event_series.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';;

@Entity('recurrence_exception')
@Index(['eventSeriesId', 'exceptionDate'], { unique: true })
export class RecurrenceExceptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => EventSeriesEntity)
  @JoinColumn({ name: 'event_series_id' })
  eventSeries: EventSeriesEntity;

  @Column({ name: 'event_series_id' })
  eventSeriesId: string;

  @Column({ type: 'date' })
  exceptionDate: Date;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}