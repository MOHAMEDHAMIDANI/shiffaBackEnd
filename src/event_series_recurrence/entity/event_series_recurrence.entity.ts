import { EventSeriesEntity } from 'src/event_series/entity/event_series.entity';
import { RecurrencePatternEntity } from 'src/recurrence_pattern/entity/recurrence_pattern.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';

@Index(['eventSeriesId', 'recurrencePatternId'], { unique: true })
@Entity('event_series_recurrence')

export class EventSeriesRecurrenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => EventSeriesEntity)
  @JoinColumn({ name: 'event_series_id' })
  eventSeries: EventSeriesEntity;

  @Column({ name: 'event_series_id' })
  eventSeriesId: string;

  @ManyToOne(() => RecurrencePatternEntity)
  @JoinColumn({ name: 'recurrence_pattern_id' })
  recurrencePattern: RecurrencePatternEntity;

  @Column({ name: 'recurrence_pattern_id' })
  recurrencePatternId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
