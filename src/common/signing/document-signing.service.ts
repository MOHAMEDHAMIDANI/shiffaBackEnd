import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { DoctorSigningKeyEntity } from 'src/prescription/entity/doctor-signing-key.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  SignatureFields,
  computeCanonicalHash,
  signatureState,
  SignatureState,
} from './canonical';

export type VerificationOutcome =
  | 'VALID'
  | 'MODIFIED'
  | 'INVALID_SIGNATURE'
  | 'LEGACY'
  | 'UNSIGNED';

/**
 * Ed25519 signing for clinical documents (letters, orders, consultation
 * reports), sharing the doctor key pairs used for prescriptions
 * (table `doctor_signing_key`).
 *
 * Flow: canonical JSON (sorted keys) → SHA-256 → Ed25519 signature.
 */
@Injectable()
export class DocumentSigningService {
  private readonly logger = new Logger(DocumentSigningService.name);

  constructor(
    @InjectRepository(DoctorSigningKeyEntity)
    private readonly keyRepo: Repository<DoctorSigningKeyEntity>,
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
  ) {}

  // ─── Keys ────────────────────────────────────────────────────────────────

  async getOrCreateKeyPair(
    doctorId: string,
  ): Promise<{ publicKey: string; privateKey: string }> {
    if (!doctorId) {
      throw new BadRequestException('Doctor ID is required for signing keys');
    }
    const select: (keyof DoctorSigningKeyEntity)[] = [
      'doctorId',
      'publicKey',
      'privateKey',
    ];
    let key = await this.keyRepo.findOne({ where: { doctorId }, select });
    if (!key) {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });
      try {
        key = await this.keyRepo.save(
          this.keyRepo.create({ doctorId, publicKey, privateKey }),
        );
        this.logger.log(`Generated Ed25519 signing keypair for doctor ${doctorId}`);
      } catch {
        // Concurrent creation (e.g. a prescription signed at the same moment):
        // doctorId is the primary key, so exactly one row wins — use it.
        key = await this.keyRepo.findOne({ where: { doctorId }, select });
        if (!key) throw new BadRequestException('Could not create signing key');
      }
    }
    return { publicKey: key.publicKey, privateKey: key.privateKey };
  }

  /** Doctor entity id for a user id (orders reference the requesting user). */
  async resolveDoctorIdForUser(userId: string): Promise<string | null> {
    if (!userId) return null;
    const doctor = await this.doctorRepo.findOne({
      where: { userId },
      select: ['id'],
    });
    return doctor?.id ?? null;
  }

  /** True when `userId` is the user behind doctor entity `doctorId`. */
  async isUserDoctor(userId: string, doctorId: string | null | undefined): Promise<boolean> {
    if (!userId || !doctorId) return false;
    if (userId === doctorId) return true; // some records store the user id
    const doctor = await this.doctorRepo.findOne({
      where: { id: doctorId },
      select: ['id', 'userId'],
    });
    return doctor?.userId === userId;
  }

  // ─── Sign / verify ───────────────────────────────────────────────────────

  async sign(
    doctorId: string,
    payload: unknown,
  ): Promise<Required<Omit<SignatureFields, 'signatureLegacy'>> & { signatureLegacy: false }> {
    const { privateKey } = await this.getOrCreateKeyPair(doctorId);
    const canonicalHash = computeCanonicalHash(payload);
    const docSignature = crypto
      .sign(null, Buffer.from(canonicalHash, 'utf8'), privateKey)
      .toString('base64');
    return {
      canonicalHash,
      docSignature,
      signedAt: new Date(),
      signedByDoctorId: doctorId,
      signatureLegacy: false,
    };
  }

  stateOf(doc: SignatureFields, payload: unknown): SignatureState {
    return signatureState(doc, payload);
  }

  /** Full cryptographic verification for public verify pages. */
  async verify(
    doc: SignatureFields,
    payload: unknown,
  ): Promise<VerificationOutcome> {
    if (!doc.signedAt || !doc.canonicalHash || !doc.docSignature) {
      return doc.signatureLegacy ? 'LEGACY' : 'UNSIGNED';
    }
    if (computeCanonicalHash(payload) !== doc.canonicalHash) return 'MODIFIED';
    if (!doc.signedByDoctorId) return 'INVALID_SIGNATURE';
    const key = await this.keyRepo.findOne({
      where: { doctorId: doc.signedByDoctorId },
    });
    if (!key?.publicKey) return 'INVALID_SIGNATURE';
    try {
      const ok = crypto.verify(
        null,
        Buffer.from(doc.canonicalHash, 'utf8'),
        key.publicKey,
        Buffer.from(doc.docSignature, 'base64'),
      );
      return ok ? 'VALID' : 'INVALID_SIGNATURE';
    } catch {
      return 'INVALID_SIGNATURE';
    }
  }

  /**
   * After an edit: drop a signature that no longer matches the content.
   * Legacy documents also lose their legacy status once edited — the edited
   * version was never issued, so it needs a real signature.
   * Returns true if anything was cleared.
   */
  invalidateIfChanged(doc: SignatureFields, payload: unknown, contentChanged: boolean): boolean {
    const stale =
      (doc.signedAt && doc.canonicalHash && computeCanonicalHash(payload) !== doc.canonicalHash) ||
      (doc.signatureLegacy && contentChanged);
    if (!stale) return false;
    doc.signedAt = null;
    doc.signedByDoctorId = null;
    doc.canonicalHash = null;
    doc.docSignature = null;
    doc.signatureLegacy = false;
    return true;
  }
}
