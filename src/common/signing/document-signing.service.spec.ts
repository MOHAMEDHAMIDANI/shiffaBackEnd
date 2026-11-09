import { DocumentSigningService } from './document-signing.service';
import {
  letterCanonical,
  orderCanonical,
  reportCanonical,
  shouldPrintQr,
  signatureState,
  stableStringify,
} from './canonical';

/** In-memory stand-ins for the two repositories the service uses. */
function makeService() {
  const keys = new Map<string, any>();
  const keyRepo: any = {
    findOne: async ({ where }: any) => keys.get(where.doctorId) ?? null,
    create: (v: any) => v,
    save: async (v: any) => {
      keys.set(v.doctorId, v);
      return v;
    },
  };
  const doctorRepo: any = {
    findOne: async ({ where }: any) =>
      where.userId === 'user-1' || where.id === 'doc-1'
        ? { id: 'doc-1', userId: 'user-1' }
        : null,
  };
  return new DocumentSigningService(keyRepo, doctorRepo);
}

const letter = () => ({
  id: 'l1',
  doctorId: 'doc-1',
  patientId: 'p1',
  visitId: 'v1',
  category: 'certificat',
  title: 'Certificat médical',
  body: 'Je soussigné certifie…',
  createdAt: new Date('2026-11-09T10:00:00Z'),
  signedAt: null as Date | null,
  canonicalHash: null as string | null,
  docSignature: null as string | null,
  signedByDoctorId: null as string | null,
  signatureLegacy: false,
});

describe('canonical helpers', () => {
  it('stableStringify is independent of key order', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } })).toBe(
      stableStringify({ a: { c: [3, { y: 2, z: 1 }], d: 2 }, b: 1 }),
    );
  });

  it('report canonical ignores fields that change on every save', () => {
    const base = { id: 'v1', doctorId: 'd', patientId: 'p', chiefComplaint: 'Toux', diagnosis: ['J06'] };
    expect(stableStringify(reportCanonical({ ...base, durationMinutes: 3, status: 'DRAFT' }))).toBe(
      stableStringify(reportCanonical({ ...base, durationMinutes: 9, status: 'COMPLETED' })),
    );
  });

  it('order canonical sorts requested tests so their order does not matter', () => {
    const o = { id: 'o1', type: 'LAB' };
    expect(stableStringify(orderCanonical(o, { requestedTests: [{ testName: 'NFS' }, { testName: 'CRP' }] }))).toBe(
      stableStringify(orderCanonical(o, { requestedTests: [{ testName: 'CRP' }, { testName: 'NFS' }] })),
    );
  });
});

describe('DocumentSigningService', () => {
  it('signs a letter and verifies it as VALID', async () => {
    const svc = makeService();
    const l = letter();
    Object.assign(l, await svc.sign('doc-1', letterCanonical(l)));
    expect(signatureState(l, letterCanonical(l))).toBe('SIGNED');
    expect(shouldPrintQr(l, letterCanonical(l))).toBe(true);
    expect(await svc.verify(l, letterCanonical(l))).toBe('VALID');
  });

  it('reports MODIFIED when content changes after signing', async () => {
    const svc = makeService();
    const l = letter();
    Object.assign(l, await svc.sign('doc-1', letterCanonical(l)));
    l.body = 'Texte modifié après signature';
    expect(signatureState(l, letterCanonical(l))).toBe('MODIFIED');
    expect(shouldPrintQr(l, letterCanonical(l))).toBe(false);
    expect(await svc.verify(l, letterCanonical(l))).toBe('MODIFIED');
  });

  it('detects a forged signature', async () => {
    const svc = makeService();
    const l = letter();
    Object.assign(l, await svc.sign('doc-1', letterCanonical(l)));
    l.docSignature = Buffer.from('not a real signature').toString('base64');
    expect(await svc.verify(l, letterCanonical(l))).toBe('INVALID_SIGNATURE');
  });

  it('unsigned documents get no QR; legacy ones keep it', async () => {
    const svc = makeService();
    const l = letter();
    expect(shouldPrintQr(l, letterCanonical(l))).toBe(false);
    expect(await svc.verify(l, letterCanonical(l))).toBe('UNSIGNED');
    l.signatureLegacy = true;
    expect(shouldPrintQr(l, letterCanonical(l))).toBe(true);
    expect(await svc.verify(l, letterCanonical(l))).toBe('LEGACY');
  });

  it('invalidateIfChanged clears a stale signature and leaves a matching one', async () => {
    const svc = makeService();
    const l = letter();
    Object.assign(l, await svc.sign('doc-1', letterCanonical(l)));
    expect(svc.invalidateIfChanged(l, letterCanonical(l), false)).toBe(false);
    expect(l.signedAt).not.toBeNull();
    l.title = 'Autre titre';
    expect(svc.invalidateIfChanged(l, letterCanonical(l), true)).toBe(true);
    expect(l.signedAt).toBeNull();
    expect(l.docSignature).toBeNull();
  });

  it('an edited legacy document loses its legacy status', () => {
    const svc = makeService();
    const l = { ...letter(), signatureLegacy: true };
    expect(svc.invalidateIfChanged(l, letterCanonical(l), false)).toBe(false);
    expect(l.signatureLegacy).toBe(true);
    expect(svc.invalidateIfChanged(l, letterCanonical(l), true)).toBe(true);
    expect(l.signatureLegacy).toBe(false);
  });

  it('resolves doctors from user ids', async () => {
    const svc = makeService();
    expect(await svc.resolveDoctorIdForUser('user-1')).toBe('doc-1');
    expect(await svc.isUserDoctor('user-1', 'doc-1')).toBe(true);
    expect(await svc.isUserDoctor('user-2', 'doc-1')).toBe(false);
  });
});
