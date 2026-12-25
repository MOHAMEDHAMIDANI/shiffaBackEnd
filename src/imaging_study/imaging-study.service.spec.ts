import { ForbiddenException } from '@nestjs/common';
import { ImagingStudyService } from './imaging-study.service';

const STUDY = '11111111-1111-4111-8111-111111111111';
const PATIENT = '22222222-2222-4222-8222-222222222222';
const CLINIC = '33333333-3333-4333-8333-333333333333';
const DOC = '44444444-4444-4444-8444-444444444444';

function build(opts: { study?: any; own?: boolean; perform?: boolean; doc?: any; reportStatus?: string; seenFrom?: boolean } = {}) {
  const docUpdates: any[] = [];
  const repo: any = { findOne: jest.fn().mockResolvedValue(opts.study ?? null), save: jest.fn((s) => Promise.resolve(s)), create: jest.fn((s) => s) };
  const docRepo: any = {
    update: jest.fn((id, data) => { docUpdates.push({ id, data }); return Promise.resolve(); }),
    findOne: jest.fn().mockResolvedValue(opts.doc ?? null),
  };
  const patientRepo: any = { find: jest.fn().mockResolvedValue([]), findOne: jest.fn().mockResolvedValue({ id: PATIENT, userId: 'u1' }) };
  const access: any = {
    isOwnPatient: jest.fn().mockResolvedValue(!!opts.own),
    canActOnImagingFacility: jest.fn().mockResolvedValue(!!opts.perform),
    canManageClinic: jest.fn().mockResolvedValue(false),
    canAccessClinic: jest.fn().mockResolvedValue(true),
    canContributePatient: jest.fn().mockResolvedValue(true),
    canReadPatient: jest.fn().mockResolvedValue(true),
    resolveToClinicId: jest.fn().mockResolvedValue(CLINIC),
  };
  const dataSource: any = {
    query: jest.fn((sql: string) =>
      Promise.resolve(sql.includes('FROM imaging_study s') ? (opts.seenFrom ? [{ '?column?': 1 }] : []) : opts.reportStatus ? [{ report_status: opts.reportStatus }] : []),
    ),
  };
  const none: any = {};
  const svc = new ImagingStudyService(repo, none, none, docRepo, patientRepo, access, dataSource, { emit: jest.fn() } as any, none);
  return { svc, docUpdates, repo, access };
}

const user = { sub: 'u1', role: 'USER' };

describe('ImagingStudyService share links', () => {
  it('caps the link at 30 days and stores an expiry', async () => {
    const { svc, docUpdates } = build({ study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, sharedWithPatient: true }, perform: true });
    const before = Date.now();
    const res = await svc.createPublicLink(user, STUDY, 365);
    const days = (res.expiresAt.getTime() - before) / 86400000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(docUpdates[0].data.publicToken).toBe(res.token);
    expect(docUpdates[0].data.publicTokenExpiresAt).toEqual(res.expiresAt);
  });

  it('refuses the patient before the report is signed', async () => {
    const { svc } = build({
      study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, orderId: 'o1', sharedWithPatient: true },
      own: true,
      reportStatus: 'DRAFT',
    });
    await expect(svc.createPublicLink(user, STUDY, 7)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('lets the patient share once the report is signed', async () => {
    const { svc } = build({
      study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, orderId: 'o1', sharedWithPatient: true },
      own: true,
      reportStatus: 'FINAL',
    });
    await expect(svc.createPublicLink(user, STUDY, 7)).resolves.toHaveProperty('token');
  });

  it('refuses staff without imaging permission', async () => {
    const { svc } = build({ study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, sharedWithPatient: true } });
    await expect(svc.createPublicLink(user, STUDY, 7)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("a doctor who is also this patient keeps the doctor's rights (no waiting for the report)", async () => {
    const { svc } = build({
      study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, orderId: 'o1', sharedWithPatient: false },
      own: true,
      perform: true,
      reportStatus: 'DRAFT',
    });
    await expect(svc.createPublicLink(user, STUDY, 7)).resolves.toHaveProperty('token');
  });

  it('staff of a facility that sees the study (it ordered the exam) can share it', async () => {
    const OTHER = '55555555-5555-4555-8555-555555555555';
    const { svc } = build({ study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, orderId: 'o1' }, seenFrom: true });
    await expect(svc.createPublicLink(user, STUDY, 7, OTHER)).resolves.toHaveProperty('token');
    // the same facility, but the study is not in its view: refused
    const b = build({ study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, orderId: 'o1' }, seenFrom: false });
    await expect(b.svc.createPublicLink(user, STUDY, 7, OTHER)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('revoking clears the token', async () => {
    const { svc, docUpdates } = build({ study: { id: STUDY, clinicId: CLINIC, documentId: DOC, patientId: PATIENT, sharedWithPatient: true }, perform: true });
    await svc.revokePublicLink(user, STUDY);
    expect(docUpdates[0].data).toEqual({ publicToken: null, publicTokenCreatedAt: null, publicTokenExpiresAt: null });
  });
});

describe('ImagingStudyService register', () => {
  it('refuses a file that belongs to another patient', async () => {
    const { svc } = build({ doc: { id: DOC, patientId: 'someone-else', uploaderId: 'other-user' } });
    await expect(
      svc.register(user, CLINIC, { patientId: PATIENT, documentId: DOC } as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ImagingStudyService listMine', () => {
  it('returns nothing for a user without a patient file', async () => {
    const { svc } = build();
    await expect(svc.listMine('u1')).resolves.toEqual([]);
  });
});
