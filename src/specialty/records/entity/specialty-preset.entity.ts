import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

/** A doctor's saved favorite for one record type: values that fill the form in one click. */
@Entity('specialty_preset')
@Index(['userId', 'recordType'])
export class SpecialtyPresetEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'user_id', type: 'uuid' }) userId: string;
  @Column({ name: 'record_type', type: 'varchar', length: 40 }) recordType: string;
  @Column({ type: 'varchar', length: 80 }) name: string;
  /** Clinical wording can be sensitive: stored encrypted like the records. */
  @Column({ type: 'text', transformer: getEncryptionTransformer() }) data: Record<string, any>;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
