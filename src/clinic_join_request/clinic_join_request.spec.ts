import { JoinRequestStatus } from './entity/clinic_join_request.entity';
import { ClinicJoinRequestService } from './clinic_join_request.service';
import { contactMatches, parseDoctorContact } from './doctor-contact';

describe('doctor contact', () => {
  it('reads a phone in any usual format', () => {
    for (const p of ['0550 12 34 56', '+213 550 12 34 56', '213550123456', '0550-12-34-56', '550123456'])
      expect(parseDoctorContact(p)).toEqual({ email: null, phoneDigits: '550123456', code: '213550123456' });
  });
  it('matches the account it was written to, nobody else', () => {
    expect(contactMatches(' Dr.A@X.dz ', { email: 'dr.a@x.dz' })).toBe(true);
    expect(contactMatches('0550123456', { phoneNumber: '213550123456' })).toBe(true);
    expect(contactMatches('0550123456', { phoneNumber: '213550123457', email: 'a@b.c' })).toBe(false);
    expect(contactMatches('garbage', { phoneNumber: null, email: null })).toBe(false);
  });
});

describe('invitations', () => {
  const setup = (request: any, o: { doctorId?: string | null; manages?: boolean; found?: any; linked?: any } = {}) => {
    const repo: any = {
      query: jest.fn(async () => (o.manages === false ? [] : [{ ok: 1 }])),
      findById: jest.fn(async () => request),
      findByIdWithBranches: jest.fn(async () => request),
      findDoctorByContact: jest.fn(async () => o.found ?? null),
      findExistingPendingRequest: jest.fn(async () => null),
      create: jest.fn(async () => request),
      linkDoctor: jest.fn(), updateStatus: jest.fn(), cancel: jest.fn(), touch: jest.fn(),
    };
    const svc: any = Object.create(ClinicJoinRequestService.prototype);
    const emit = jest.fn();
    Object.assign(svc, {
      joinRequestRepository: repo,
      clinicOwnerRepository: { findByUserId: async () => null },
      clinicBranchRepository: { findById: async (id: string) => ({ id, clinicId: 'c', address: '' }), findByClinicId: async () => [{ id: 'b' }] },
      doctorRepository: { findByUserId: async () => (o.doctorId === null ? null : { id: o.doctorId ?? 'd', userId: 'du' }) },
      doctorBranchAssociationRepository: {
        findByDoctorAndBranch: async () => o.linked ?? null, findAnyByDoctorAndBranch: async () => ({ isActive: true }), countActiveDoctorsByBranch: async () => 0,
      },
      userRepository: { findOneById: async () => ({ email: 'me@x.dz', phoneNumber: '213550123456' }) },
      conversationService: { addDoctorToClinicChat: async () => {}, addStaffToBranchChat: async () => {} },
      eventEmitter: { emit },
      logger: { log() {}, warn() {}, error() {} },
    });
    return { svc, repo, emit };
  };
  const req = (over: any = {}) => ({
    id: 'r', clinicId: 'c', branchIds: ['b'], doctorCode: '0550123456', doctorId: 'd', requestedById: 'own', status: JoinRequestStatus.PENDING,
    updatedAt: new Date(Date.now() - 3600e3), clinic: { name: 'El Amel', facilityType: 'RADIOLOGY', branches: [{ id: 'b', name: 'Centre' }] },
    doctor: { id: 'd', userId: 'du', user: { firstName: 'Amina', lastName: 'B', password: 'secret' } }, ...over,
  });
  const code = (p: Promise<any>) => p.then(() => 'ok', (e) => e.getResponse?.()?.code ?? e.message);

  it('an unknown contact is said, not stored', async () => {
    const { svc, repo } = setup(req());
    expect(await code(svc.createRequest({ clinicId: 'c', branchIds: ['b'], doctorCode: 'x@y.z' }, 'own'))).toBe('JOIN_DOCTOR_NOT_FOUND');
    expect(repo.create).not.toHaveBeenCalled();
  });
  it('a doctor already there is said', async () => {
    const { svc } = setup(req(), { found: { doctorId: 'd', userId: 'du' }, linked: { id: 1 } });
    expect(await code(svc.createRequest({ clinicId: 'c', branchIds: ['b'], doctorCode: 'x@y.z' }, 'own'))).toBe('JOIN_ALREADY_MEMBER');
  });
  it('sends to the doctor with the clinic name, and returns no user record', async () => {
    const { svc, emit } = setup(req(), { found: { doctorId: 'd', userId: 'du' } });
    const view = await svc.createRequest({ clinicId: 'c', branchIds: ['b'], doctorCode: '0550 12 34 56' }, 'own');
    expect(emit).toHaveBeenCalledWith('clinic.join.requested', expect.objectContaining({ recipientIds: ['du'], context: { clinicName: 'El Amel' } }));
    expect(emit.mock.calls[0][1].data.link).toBe('/invitations?id=r');
    expect(JSON.stringify(view)).not.toContain('secret');
  });
  it('accepting tells the owner, on the page of that facility type', async () => {
    const { svc, repo, emit } = setup(req());
    await svc.respondToRequest('r', 'du', { approve: true });
    expect(repo.updateStatus).toHaveBeenCalledWith('r', JoinRequestStatus.APPROVED);
    expect(emit).toHaveBeenCalledWith('clinic.join.approved', expect.objectContaining({ recipientIds: ['own'] }));
    expect(emit.mock.calls[0][1].context.doctorName).toBe('Amina B');
    expect(emit.mock.calls[0][1].data.link).toBe('/Radiology/Radiologists?tab=active');
  });
  it('an unlinked request is only for the doctor it was written to', async () => {
    const other = setup(req({ doctorId: null, doctorCode: 'someone@else.dz' }));
    expect(await code(other.svc.respondToRequest('r', 'u', { approve: true }))).toBe('This request is not for you');
    expect(other.repo.linkDoctor).not.toHaveBeenCalled();
    const mine = setup(req({ doctorId: null }));
    expect(await code(mine.svc.respondToRequest('r', 'u', { approve: false }))).toBe('ok');
    expect(mine.repo.linkDoctor).toHaveBeenCalledWith('r', 'd');
  });
  it('another doctor, or an account without doctor profile, cannot answer', async () => {
    expect(await code(setup(req(), { doctorId: 'd2' }).svc.respondToRequest('r', 'u', { approve: true }))).toBe('This request is not for you');
    expect(await code(setup(req(), { doctorId: null }).svc.respondToRequest('r', 'u', { approve: true }))).not.toBe('ok');
  });
  it('resend waits 10 minutes; list, cancel and resend need the right to manage doctors', async () => {
    expect(await code(setup(req({ updatedAt: new Date() })).svc.resendRequest('r', 'own'))).toBe('JOIN_RESEND_TOO_SOON');
    expect(await code(setup(req()).svc.resendRequest('r', 'own'))).toBe('ok');
    for (const call of ['resendRequest', 'cancelRequest'])
      expect(await code(setup(req(), { manages: false }).svc[call]('r', 'u'))).toContain('do not manage');
    expect(await code(setup(req(), { manages: false }).svc.getSentRequests('u', undefined, 'c'))).toContain('do not manage');
  });
});
