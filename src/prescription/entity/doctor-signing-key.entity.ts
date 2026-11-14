import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

// SECURITY: MVP — private key is encrypted at rest with the app encryption key
// but is NOT HSM/KMS-backed. Anyone with DB access + the app secret can forge
// signatures for any doctor. Migrate to a secrets manager before production scale.

@Entity('doctor_signing_key')
export class DoctorSigningKeyEntity {
  @PrimaryColumn({ type: 'uuid' })
  doctorId: string;

  /** Public key in SPKI PEM or hex/base64 format */
  @Column({ type: 'text' })
  publicKey: string;

  /** Encrypted Ed25519 PKCS8 PEM or seed */
  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
    select: false,
  })
  privateKey: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
