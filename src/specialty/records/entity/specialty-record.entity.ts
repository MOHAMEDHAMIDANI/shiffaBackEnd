import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

/**
 * A case followed over time by a specialty (a pregnancy, a fracture, a
 * glaucoma…). Its records hang off it; closing it keeps them readable.
 */
@Entity('specialty_episode')
@Index(['patientId', 'kind', 'status'])
export class SpecialtyEpisodeEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ type: 'varchar', length: 40 }) kind: string;
  @Column({ name: 'specialty_key', type: 'varchar', length: 60, nullable: true }) specialtyKey: string | null;
  /** ACTIVE, or the close status of the kind (DELIVERED, MISCARRIAGE…). */
  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' }) status: string;
  @Column({ name: 'started_on', type: 'date' }) startedOn: string;
  @Column({ name: 'ended_on', type: 'date', nullable: true }) endedOn: string | null;
  /** Inputs of the episode kind's fields (encrypted JSON). */
  @Column({ type: 'text', transformer: getEncryptionTransformer() }) data: Record<string, any>;
  /** Link to a row elsewhere (e.g. the booklet's pregnancy id). */
  @Column({ name: 'link_ref', type: 'uuid', nullable: true }) linkRef: string | null;
  @Column({ name: 'facility_id', type: 'uuid', nullable: true }) facilityId: string | null;
  @Column({ name: 'doctor_id', type: 'uuid', nullable: true }) doctorId: string | null;
  @Column({ name: 'created_by_user_id', type: 'uuid' }) createdByUserId: string;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}

/**
 * One specialty clinical record (antenatal visit, ultrasound, ECG,
 * refraction…). Only the inputs are stored; computed values and flags are
 * derived on read from the record type definition, so they never go stale.
 */
@Entity('specialty_record')
@Index(['patientId', 'recordType', 'recordedOn'])
export class SpecialtyRecordEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'record_type', type: 'varchar', length: 40 }) recordType: string;
  @Column({ name: 'specialty_key', type: 'varchar', length: 60, nullable: true }) specialtyKey: string | null;
  @Index()
  @Column({ name: 'episode_id', type: 'uuid', nullable: true }) episodeId: string | null;
  @Index()
  @Column({ name: 'visit_id', type: 'uuid', nullable: true }) visitId: string | null;
  @Column({ name: 'recorded_on', type: 'date' }) recordedOn: string;
  @Column({ type: 'text', transformer: getEncryptionTransformer() }) data: Record<string, any>;
  /** Medical document ids (ECG trace, ultrasound images…). */
  @Column({ type: 'uuid', array: true, default: () => "'{}'" }) attachments: string[];
  /**
   * Pictures of the 3D charts in fixed views, per chart field ({ location: 'data:image/jpeg;base64,…' }),
   * printed in the PDF. Heavy: not loaded with the record, read only for printing.
   */
  @Column({ name: 'chart_images', type: 'text', nullable: true, select: false, transformer: getEncryptionTransformer() })
  chartImages: Record<string, string> | null;
  @Column({ name: 'facility_id', type: 'uuid', nullable: true }) facilityId: string | null;
  @Column({ name: 'doctor_id', type: 'uuid', nullable: true }) doctorId: string | null;
  @Column({ name: 'recorded_by_user_id', type: 'uuid' }) recordedByUserId: string;
  @Column({ name: 'deleted_at', type: 'timestamptz', nullable: true }) deletedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' }) updatedAt: Date;
}
