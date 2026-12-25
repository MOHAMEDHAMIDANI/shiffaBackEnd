import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { PrescriptionEntity } from '../entity/prescription.entity';
import { DoctorSigningKeyEntity } from '../entity/doctor-signing-key.entity';
import { PrescriptionSigningService } from './prescription-signing.service';
import { prescription_status, dispensing_status } from 'src/common/enum/all.enum';

describe('PrescriptionSigningService', () => {
  let service: PrescriptionSigningService;

  // In-memory mock storage
  let prescriptions: Map<string, PrescriptionEntity>;
  let doctorKeys: Map<string, DoctorSigningKeyEntity>;

  beforeEach(async () => {
    prescriptions = new Map();
    doctorKeys = new Map();

    const mockPrescriptionRepo = {
      findOne: jest.fn().mockImplementation((opts) => {
        if (opts?.where?.id)
          return Promise.resolve(prescriptions.get(opts.where.id) || null);
        if (opts?.where?.verificationToken) {
          for (const rx of prescriptions.values()) {
            if (rx.verificationToken === opts.where.verificationToken) {
              return Promise.resolve(rx);
            }
          }
        }
        return Promise.resolve(null);
      }),
      save: jest.fn().mockImplementation((rx: PrescriptionEntity) => {
        prescriptions.set(rx.id, rx);
        return Promise.resolve(rx);
      }),
    };

    const mockKeyRepo = {
      findOne: jest.fn().mockImplementation((opts) => {
        const key = doctorKeys.get(opts?.where?.doctorId) || null;
        return Promise.resolve(key);
      }),
      create: jest.fn().mockImplementation((dto) => ({
        ...dto,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      save: jest.fn().mockImplementation((entity: DoctorSigningKeyEntity) => {
        doctorKeys.set(entity.doctorId, entity);
        return Promise.resolve(entity);
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PrescriptionSigningService,
        {
          provide: getRepositoryToken(PrescriptionEntity),
          useValue: mockPrescriptionRepo,
        },
        {
          provide: getRepositoryToken(DoctorSigningKeyEntity),
          useValue: mockKeyRepo,
        },
      ],
    }).compile();

    service = module.get<PrescriptionSigningService>(PrescriptionSigningService);
  });

  function createSamplePrescription(overrides: Partial<PrescriptionEntity> = {}): PrescriptionEntity {
    const rx = {
      id: 'rx-uuid-001',
      prescriptionNumber: 'RX-2026-0001',
      doctorId: 'doctor-uuid-101',
      patientId: 'patient-uuid-201',
      // Always running: a fixed expiry date made these tests fail once it had passed
      prescriptionDate: new Date(Date.now() - 86_400_000),
      expiryDate: new Date(Date.now() + 90 * 86_400_000),
      status: prescription_status.FINALIZED,
      dispensingStatus: dispensing_status.NOT_DISPENSED,
      items: [
        {
          id: 'item-1',
          medicationName: 'Amoxicilline 1g',
          dosage: '1 sachet',
          frequency: '2x/jour',
          durationDays: 7,
          qsp: '7 jours',
        } as any,
      ],
      doctor: {
        id: 'doctor-uuid-101',
        user: { firstName: 'Ahmed', lastName: 'Meziane' },
      } as any,
      ...overrides,
    } as PrescriptionEntity;

    prescriptions.set(rx.id, rx);
    return rx;
  }

  // ── Test 1: Sign → Verify → VALID ─────────────────────────────────────────
  it('1. should sign a prescription and verify it as VALID with minimal pharmacy metadata', async () => {
    const rx = createSamplePrescription();

    const signed = await service.signPrescription(rx);
    expect(signed.canonicalHash).toBeDefined();
    expect(signed.rxSignature).toBeDefined();
    expect(signed.verificationToken).toBeDefined();
    expect(signed.signedAt).toBeDefined();

    const result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('VALID');
    expect(result.prescriptionNumber).toBe('RX-2026-0001');
    expect(result.doctorName).toBe('Dr. Ahmed Meziane');
    expect(result.medicationCount).toBe(1);
    expect(result.verifiedAt).toBeDefined();
  });

  // ── Test 2: Mutate canonicalHash → INVALID ──────────────────────────────────
  it('2. should return INVALID if canonicalHash was tampered with after signing', async () => {
    const rx = createSamplePrescription();
    const signed = await service.signPrescription(rx);

    signed.canonicalHash = 'corrupted_hash_value_12345';

    const result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('INVALID');
    expect(result.reason).toContain('modified after signing');
  });

  // ── Test 3: Mutate medication name → INVALID ──────────────────────────────
  it('3. should return INVALID if a medication name was mutated after signing', async () => {
    const rx = createSamplePrescription();
    const signed = await service.signPrescription(rx);

    // Tamper with the items directly
    signed.items[0].medicationName = 'Tramadol 200mg';

    const result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('INVALID');
    expect(result.reason).toContain('modified after signing');
  });

  // ── Test 4: Past expiryDate → EXPIRED ─────────────────────────────────────
  it('4. should return EXPIRED if the prescription expiry date is in the past', async () => {
    const rx = createSamplePrescription({
      expiryDate: new Date('2020-01-01'),
    });
    const signed = await service.signPrescription(rx);

    const result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('EXPIRED');
    expect(result.prescriptionNumber).toBe('RX-2026-0001');
  });

  // ── Test 5: status === REVOKED → REVOKED ──────────────────────────────────
  it('5. should return REVOKED if prescription status has been revoked', async () => {
    const rx = createSamplePrescription();
    const signed = await service.signPrescription(rx);

    // Doctor revokes
    signed.status = prescription_status.REVOKED;

    const result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('REVOKED');
    expect(result.prescriptionNumber).toBe('RX-2026-0001');
  });

  // ── Test 6: dispensingStatus === FULLY_DISPENSED / DISPENSED → ALREADY_DISPENSED
  it('6. should return ALREADY_DISPENSED if dispensingStatus is DISPENSED or FULLY_DISPENSED', async () => {
    const rx = createSamplePrescription();
    const signed = await service.signPrescription(rx);

    signed.dispensingStatus = dispensing_status.DISPENSED;
    let result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('ALREADY_DISPENSED');

    signed.dispensingStatus = 'FULLY_DISPENSED' as any;
    result = await service.verifyToken(signed.verificationToken);
    expect(result.status).toBe('ALREADY_DISPENSED');
  });

  // ── Test 7: DRAFT status → INVALID ───────────────────────────────────────
  it('7. should return INVALID if prescription is in DRAFT status', async () => {
    const rx = createSamplePrescription({
      status: prescription_status.DRAFT,
      verificationToken: 'draft-token-999',
    });

    const result = await service.verifyToken(rx.verificationToken);
    expect(result.status).toBe('INVALID');
    expect(result.reason).toContain('unfinalized draft');
  });

  // ── Test 8: Block revoking already-dispensed prescription ────────────────
  it('8. should throw BadRequestException when revoking an already-dispensed prescription', async () => {
    const rx = createSamplePrescription({
      dispensingStatus: dispensing_status.DISPENSED,
    });

    await expect(service.revokePrescription(rx.id, rx.doctorId)).rejects.toThrow(
      'Cannot revoke a prescription that has already been dispensed',
    );
  });

  // ── Test 9: Successfully revoke active prescription ───────────────────────
  it('9. should successfully revoke an active prescription and verify as REVOKED', async () => {
    const rx = createSamplePrescription();
    await service.signPrescription(rx);

    const revoked = await service.revokePrescription(rx.id, rx.doctorId);
    expect(revoked.status).toBe(prescription_status.REVOKED);
    expect(revoked.rxSignature).toBeNull();

    const result = await service.verifyToken(rx.verificationToken);
    expect(result.status).toBe('REVOKED');
    expect(result.reason).toContain('revoked or cancelled');
  });
  // ── Test 10: v2 binds the issuing facility ───────────────────────────────
  it('10. should return INVALID if the prescription is moved to another facility after signing', async () => {
    const rx = createSamplePrescription({ clinicId: 'hospital-A' } as any);
    await service.signPrescription(rx);
    expect((await service.verifyToken(rx.verificationToken)).status).toBe('VALID');

    (rx as any).clinicId = 'hospital-B';
    const result = await service.verifyToken(rx.verificationToken);
    expect(result.status).toBe('INVALID');
    expect(result.reason).toContain('modified after signing');
  });

  // ── Test 11: prescriptions signed before v2 stay valid ────────────────────
  it('11. should still verify a prescription signed with the v1 format', async () => {
    const crypto = require('crypto');
    const rx = createSamplePrescription({ clinicId: 'clinic-1' } as any);
    const { privateKey } = await service.getOrCreateKeyPair(rx.doctorId);
    const hash = service.computeHash(service.canonicalize(rx, 1));
    rx.canonicalHash = hash;
    rx.rxSignature = crypto.sign(null, Buffer.from(hash, 'utf8'), privateKey).toString('base64');
    rx.verificationToken = 'legacy-token';
    rx.signedAt = new Date();
    prescriptions.set(rx.id, rx);

    expect((await service.verifyToken('legacy-token')).status).toBe('VALID');
  });
});
