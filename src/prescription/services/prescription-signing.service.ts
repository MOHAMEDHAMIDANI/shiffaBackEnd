import { specialtyPractitioner } from 'src/specialty/catalog/specialty-catalog.service';
import { facilityMainPhone } from 'src/common/utils/facility-phone';
import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as crypto from 'crypto';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { DoctorSigningKeyEntity } from '../entity/doctor-signing-key.entity';
import { prescription_status, dispensing_status } from 'src/common/enum/all.enum';

export interface RxItemView {
  id?: string;
  medicationName: string;
  medicationNameAr?: string | null;
  dosage?: string | null;
  dosageForm?: string | null;
  frequency?: string | null;
  durationDays?: number | null;
  quantity?: number | null;
  quantityUnit?: string | null;
  instructions?: string | null;
  instructionsAr?: string | null;
  isGenericAllowed?: boolean;
  isDispensed?: boolean;
  dispensedQty?: number | null;
  dispensedAt?: Date | null;
}

export interface VerificationResult {
  status: 'VALID' | 'PARTIALLY_DISPENSED' | 'EXPIRED' | 'REVOKED' | 'ALREADY_DISPENSED' | 'INVALID';
  prescriptionNumber?: string;
  prescriptionType?: string;
  issuedDate?: Date | string;
  expiryDate?: Date | string | null;
  signedAt?: Date | string | null;
  validityPeriodDays?: number;
  doctorName?: string;
  doctorSpecialty?: string;
  clinicName?: string;
  /** Hospital service the prescription was written in */
  serviceName?: string;
  clinicAddress?: string;
  clinicPhone?: string;
  patientName?: string;
  patientAge?: number | null;
  patientGender?: string | null;
  patientBirthDate?: Date | string | null;
  medicationCount?: number;
  items?: RxItemView[];
  dispensingStatus?: string;
  dispensedAt?: Date | string | null;
  dispensedBy?: string | null;
  refillsAllowed?: number | null;
  refillsUsed?: number;
  isRenewable?: boolean;
  verifiedAt?: string;
  reason?: string;
}


@Injectable()
export class PrescriptionSigningService {
  private readonly logger = new Logger(PrescriptionSigningService.name);

  constructor(
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    @InjectRepository(DoctorSigningKeyEntity)
    private readonly keyRepo: Repository<DoctorSigningKeyEntity>,
  ) {}

  /**
   * Retrieves an existing Ed25519 key pair for a doctor, or lazily generates and stores
   * a new key pair if one doesn't exist.
   */
  async getOrCreateKeyPair(
    doctorId: string,
  ): Promise<{ publicKey: string; privateKey: string }> {
    if (!doctorId) {
      throw new BadRequestException('Doctor ID is required for signing keys');
    }

    let keyEntity = await this.keyRepo.findOne({
      where: { doctorId },
      select: ['doctorId', 'publicKey', 'privateKey', 'createdAt', 'updatedAt'],
    });
    if (!keyEntity) {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      });

      keyEntity = this.keyRepo.create({
        doctorId,
        publicKey,
        privateKey,
      });

      keyEntity = await this.keyRepo.save(keyEntity);
      this.logger.log(`Generated new Ed25519 signing keypair for doctor ${doctorId}`);
    }

    return {
      publicKey: keyEntity.publicKey,
      privateKey: keyEntity.privateKey,
    };
  }

  /**
   * Produces a deterministic canonical JSON string representing the tamper-evident
   * fields of a prescription.
   */
  /**
   * Canonical JSON of what the doctor signs. v2 (current) also binds WHERE the
   * prescription was issued — facility, branch and hospital service — so the
   * facility stamp printed next to the signature cannot be moved to another
   * facility. v1 (no marker) stays verifiable for prescriptions signed before.
   */
  canonicalize(prescription: PrescriptionEntity, version: 1 | 2 = 2): string {
    if (version === 1) return this.canonicalizeV1(prescription);
    const v1 = JSON.parse(this.canonicalizeV1(prescription));
    return JSON.stringify({
      ...v1,
      branchId: prescription.branchId || null,
      canonicalVersion: 2,
      issuingFacilityId: prescription.clinicId || null,
      serviceId: prescription.serviceId || null,
    });
  }

  private canonicalizeV1(prescription: PrescriptionEntity): string {
    const items = (prescription.items || [])
      .map((item) => ({
        dosage: item.dosage ? String(item.dosage).trim() : null,
        durationDays: item.durationDays != null ? item.durationDays : null,
        frequency: item.frequency ? String(item.frequency).trim() : null,
        medicationName: (item.medicationName || '').trim(),
        qsp: item.qsp ? String(item.qsp).trim() : null,
      }))
      .sort((a, b) => a.medicationName.localeCompare(b.medicationName));

    const payload = {
      doctorId: prescription.doctorId || '',
      expiryDate: prescription.expiryDate
        ? new Date(prescription.expiryDate).toISOString().slice(0, 10)
        : null,
      issuedDate: prescription.prescriptionDate
        ? new Date(prescription.prescriptionDate).toISOString().slice(0, 10)
        : '',
      items,
      patientId: prescription.patientId || '',
      prescriptionId: prescription.id || '',
      prescriptionNumber: prescription.prescriptionNumber || '',
    };

    return JSON.stringify(payload);
  }

  /**
   * Computes the SHA-256 hash of the canonical JSON string.
   */
  computeHash(canonicalJson: string): string {
    return crypto.createHash('sha256').update(canonicalJson, 'utf8').digest('hex');
  }

  /**
   * Signs a prescription using the doctor's Ed25519 private key:
   * 1. Produces canonical JSON
   * 2. Computes SHA-256 hash
   * 3. Signs hash with doctor's Ed25519 private key
   * 4. Generates unique verificationToken
   * 5. Saves canonicalHash, rxSignature, verificationToken, and signedAt
   */
  async signPrescription(
    prescription: PrescriptionEntity,
  ): Promise<PrescriptionEntity> {
    const doctorId = prescription.doctorId;
    if (!doctorId) {
      throw new BadRequestException('Prescription must have a doctorId to be signed');
    }

    // Ensure items are present
    if (!prescription.items) {
      const full = await this.prescriptionRepo.findOne({
        where: { id: prescription.id },
        relations: ['items'],
      });
      if (full?.items) {
        prescription.items = full.items;
      }
    }

    const keyPair = await this.getOrCreateKeyPair(doctorId);
    const canonicalJson = this.canonicalize(prescription);
    const canonicalHash = this.computeHash(canonicalJson);

    const signature = crypto
      .sign(null, Buffer.from(canonicalHash, 'utf8'), keyPair.privateKey)
      .toString('base64');

    prescription.canonicalHash = canonicalHash;
    prescription.rxSignature = signature;
    prescription.verificationToken =
      prescription.verificationToken || crypto.randomUUID();
    prescription.signedAt = new Date();

    return this.prescriptionRepo.save(prescription);
  }

  /**
   * Verifies a prescription by its public verificationToken.
   * Performs cryptographic signature and hash verification, followed by business checks
   * (revocation, dispensing, expiry).
   */
  async verifyToken(token: string): Promise<VerificationResult> {
    if (!token) {
      return { status: 'INVALID', reason: 'Token is required' };
    }

    const rxRelations = [
      'doctor',
      'doctor.user',
      'items',
      'clinic',
      'branch',
      'patient',
      'patient.user',
    ];

    let rx = await this.prescriptionRepo.findOne({
      where: { verificationToken: token },
      relations: rxRelations,
    });

    if (!rx) {
      const isUuid =
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token);
      if (isUuid) {
        rx = await this.prescriptionRepo.findOne({
          where: { id: token },
          relations: rxRelations,
        });
      }
    }

    if (!rx) {
      return { status: 'INVALID', reason: 'Prescription not found' };
    }

    // ── Build reusable helpers ────────────────────────────────────────────────
    const doctorUser = rx.doctor?.user;
    const doctorName = doctorUser
      ? `Dr. ${doctorUser.firstName ?? ''} ${doctorUser.lastName ?? ''}`.trim()
      : 'Dr.';
    const doctorSpecialty = specialtyPractitioner(rx.doctor?.specialization) || undefined;

    const clinicName = (rx.clinic as any)?.name || undefined;
    let serviceName: string | undefined;
    if (rx.serviceId) {
      const [svc] = await this.prescriptionRepo.manager.query(`SELECT name FROM department WHERE id = $1`, [rx.serviceId]);
      serviceName = svc?.name || undefined;
    }
    const clinicAddress =
      rx.adresseBranche ||
      (rx.branch as any)?.address ||
      (rx.clinic as any)?.address ||
      undefined;
    const clinicPhone =
      rx.numeroBranche ||
      (rx.branch as any)?.phoneNumber ||
      (await facilityMainPhone(this.prescriptionRepo.manager?.connection as any, rx.clinicId).catch(() => '')) ||
      undefined;

    let patientName: string | undefined = undefined;
    if (rx.patient) {
      const pUser = (rx.patient as any).user;
      const fName = rx.patient.firstName || pUser?.firstName || '';
      const lName = rx.patient.lastName || pUser?.lastName || '';
      if (fName || lName) {
        patientName = `${fName} ${lName}`.trim();
      }
    }
    const patientBirthDate = rx.dateNaissance || rx.patient?.dateOfBirth || null;
    let patientAge: number | null = null;
    if (patientBirthDate) {
      try {
        const dob = new Date(patientBirthDate);
        const diff = Date.now() - dob.getTime();
        const ageDate = new Date(diff);
        patientAge = Math.abs(ageDate.getUTCFullYear() - 1970);
      } catch {
        patientAge = null;
      }
    }
    const patientGender = rx.patient?.gender || null;

    const buildItems = (): RxItemView[] =>
      (rx!.items || [])
        .slice()
        .sort((a, b) => (a.sequenceNumber ?? 0) - (b.sequenceNumber ?? 0))
        .map((i) => ({
          id: i.id,
          medicationName: i.medicationName || '',
          medicationNameAr: i.medicationNameAr || null,
          dosage: i.dosage || null,
          dosageForm: i.dosageForm || null,
          frequency: i.frequency || null,
          durationDays: i.durationDays ?? null,
          quantity: i.quantity ?? null,
          quantityUnit: i.quantityUnit || null,
          instructions: i.instructions || null,
          instructionsAr: i.instructionsAr || null,
          isGenericAllowed: i.isGenericAllowed,
          isDispensed: i.isDispensed,
          dispensedQty: i.dispensedQty ?? null,
          dispensedAt: i.dispensedAt ?? null,
        }));

    const baseFields = {
      prescriptionNumber: rx.prescriptionNumber,
      prescriptionType: rx.prescriptionType,
      issuedDate: rx.prescriptionDate,
      expiryDate: rx.expiryDate ?? null,
      signedAt: rx.signedAt ?? null,
      validityPeriodDays: rx.validityPeriodDays,
      doctorName: doctorName,
      doctorSpecialty,
      clinicName,
      serviceName,
      clinicAddress,
      clinicPhone,
      patientName,
      patientAge,
      patientGender,
      patientBirthDate,
      medicationCount: rx.items?.length || 0,
      items: buildItems(),
      dispensingStatus: rx.dispensingStatus,
      dispensedAt: rx.dispensedAt ?? null,
      dispensedBy: rx.dispensedBy ?? null,
      refillsAllowed: rx.refillsAllowed ?? null,
      refillsUsed: rx.refillsUsed ?? 0,
      isRenewable: rx.isRenewable,
      verifiedAt: new Date().toISOString(),
    };

    // 0. Check REVOCATION first (before signature check, since revoking clears signature)
    if (
      rx.status === prescription_status.REVOKED ||
      rx.status === prescription_status.CANCELLED
    ) {
      return {
        status: 'REVOKED',
        reason: 'This prescription has been revoked or cancelled by the prescribing physician',
        ...baseFields,
      };
    }

    // 0b. DRAFT prescriptions are not valid medical documents
    if (rx.status === prescription_status.DRAFT) {
      return {
        status: 'INVALID',
        reason: 'This prescription is an unfinalized draft and has not been issued',
        ...baseFields,
      };
    }

    // ── Must have signature and hash ──────────────────────────────────────────
    if (!rx.rxSignature || !rx.canonicalHash) {
      return { status: 'INVALID', reason: 'Prescription is not digitally signed', ...baseFields };
    }

    const key = await this.keyRepo.findOne({ where: { doctorId: rx.doctorId } });
    if (!key || !key.publicKey) {
      return { status: 'INVALID', reason: 'Signing key unavailable', ...baseFields };
    }

    // 1. Content integrity (current format, else the v1 format of older signatures)
    const matches =
      this.computeHash(this.canonicalize(rx, 2)) === rx.canonicalHash ||
      this.computeHash(this.canonicalize(rx, 1)) === rx.canonicalHash;
    if (!matches) {
      return {
        status: 'INVALID',
        reason: 'Prescription content has been modified after signing',
        ...baseFields,
      };
    }

    // 2. Ed25519 signature
    let isSignatureValid = false;
    try {
      isSignatureValid = crypto.verify(
        null,
        Buffer.from(rx.canonicalHash, 'utf8'),
        key.publicKey,
        Buffer.from(rx.rxSignature, 'base64'),
      );
    } catch {
      isSignatureValid = false;
    }

    if (!isSignatureValid) {
      return { status: 'INVALID', reason: 'Digital signature verification failed', ...baseFields };
    }

    // 3. EXPIRED check
    if (rx.expiryDate) {
      const expDate = new Date(rx.expiryDate);
      expDate.setHours(23, 59, 59, 999);
      if (expDate.getTime() < Date.now()) {
        return {
          status: 'EXPIRED',
          reason: `Prescription validity expired on ${new Date(rx.expiryDate).toLocaleDateString()}`,
          ...baseFields,
        };
      }
    }

    // 4. DISPENSED checks (Fully vs Partially dispensed)
    const items = rx.items || [];
    const hasItems = items.length > 0;
    const allItemsDispensed = hasItems && items.every((i) => i.isDispensed);
    const anyItemDispensed = items.some((i) => i.isDispensed);

    if (
      rx.dispensingStatus === dispensing_status.DISPENSED ||
      (rx.dispensingStatus as any) === 'FULLY_DISPENSED' ||
      allItemsDispensed
    ) {
      return {
        status: 'ALREADY_DISPENSED',
        reason: rx.dispensedBy
          ? `Prescription was already fully dispensed by ${rx.dispensedBy}`
          : 'This prescription has already been fully dispensed',
        ...baseFields,
      };
    }

    if (
      rx.dispensingStatus === dispensing_status.PARTIALLY_DISPENSED ||
      anyItemDispensed
    ) {
      return {
        status: 'PARTIALLY_DISPENSED',
        reason: 'Some items have already been dispensed. Remaining items are eligible for dispensing.',
        ...baseFields,
      };
    }

    // 5. VALID
    return { status: 'VALID', ...baseFields };
  }




  /**
   * Revokes a prescription. Sets status to REVOKED and clears rxSignature.
   */
  async revokePrescription(
    id: string,
    doctorId?: string,
  ): Promise<PrescriptionEntity> {
    const rx = await this.prescriptionRepo.findOne({
      where: { id },
      relations: ['items', 'doctor'],
    });

    if (!rx) {
      throw new NotFoundException(`Prescription ${id} not found`);
    }

    if (
      doctorId &&
      rx.doctorId !== doctorId &&
      (rx.doctor as any)?.userId !== doctorId
    ) {
      throw new BadRequestException('Only the issuing doctor can revoke this prescription');
    }

    const isDispensed =
      rx.status === prescription_status.FILLED ||
      rx.status === prescription_status.PARTIALLY_FILLED ||
      rx.dispensingStatus === dispensing_status.DISPENSED ||
      rx.dispensingStatus === dispensing_status.PARTIALLY_DISPENSED ||
      Boolean(rx.items?.some((i) => i.isDispensed));

    if (isDispensed) {
      throw new BadRequestException(
        'Cannot revoke a prescription that has already been dispensed by a pharmacy',
      );
    }

    rx.status = prescription_status.REVOKED;
    // Clear signature so any duplicate/cached verification attempt detects revocation
    rx.rxSignature = null as any;

    return this.prescriptionRepo.save(rx);
  }
}
