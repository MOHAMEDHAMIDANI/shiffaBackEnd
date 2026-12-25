import { ImagingStudyService } from './imaging-study.service';

const CLINIC = '33333333-3333-4333-8333-333333333333';
const order = (id: string) => ({ id, clinicId: CLINIC, status: 'COMPLETED', accessionNumber: `N-${id}`, patientId: 'p', patient: { userId: 'pu' }, branchId: 'b' });

/** In-memory studies; `sent` lists the exams already delivered. */
function build(sent: string[], studies: any[] = []) {
  const result: any = { orderId: 'o1', dicomStudyInstanceUid: 'u1', resultDocumentId: 'd1' };
  const repo: any = {
    find: async ({ where }: any) => studies.filter((s) => s.studyInstanceUid === where.studyInstanceUid && !s.supersededAt),
    findOne: async ({ where }: any) => studies.find((s) => s.id === where.id) ?? null,
    create: (s: any) => ({ ...s }),
    save: async (s: any) => {
      if (!s.id) { s.id = `s${studies.length + 1}`; studies.unshift(s); }
      return s;
    },
    update: async (w: any, v: any) => {
      const hit = studies.filter((s) => s.id === w.id && (!('reviewState' in w) || s.reviewState === w.reviewState));
      hit.forEach((s) => Object.assign(s, v));
      return { affected: hit.length };
    },
    query: async (_sql: string, [orderId, id]: string[]) =>
      studies.filter((s) => s.orderId === orderId && s.id !== id && s.reviewState !== 'PENDING').forEach((s) => (s.supersededAt = new Date())),
  };
  const redo: any = {
    isDelivered: async (id: string) => sent.includes(id),
    openRedo: async () => null,
    createLinkedExam: jest.fn(async () => ({ ...order('o2'), status: 'SUBMITTED' })),
    notifyLateImages: jest.fn(async () => {}),
    notifyRequester: jest.fn(),
  };
  const results: any = { findOne: async ({ where }: any) => (where.orderId === 'o1' ? result : null), create: (r: any) => r, save: jest.fn(async (r: any) => r) };
  const orders: any = { findOne: async ({ where }: any) => order(where.id), update: jest.fn() };
  const access: any = { canActOnImagingOrder: async () => true };
  const svc = new ImagingStudyService(
    repo, orders, results, { update: jest.fn() } as any, { findOne: jest.fn() } as any, access, { query: async () => [] } as any, { emit: jest.fn() } as any, redo,
  );
  return { svc, studies, result, redo, results };
}
const row = () => ({ id: 's0', clinicId: CLINIC, orderId: 'o1', studyInstanceUid: 'u1', documentId: 'd1', imageCount: 10 });
const user = { sub: 'u' };

describe('images arriving for an exam', () => {
  it('not sent yet: the newest set is the result, the older one is kept as replaced', async () => {
    const { svc, studies, result } = build([], [row()]);
    await svc.recordGatewayStudy(CLINIC, { studyInstanceUid: 'u2', documentId: 'd2', imageCount: 8 }, order('o1') as any);
    expect(result).toMatchObject({ dicomStudyInstanceUid: 'u2', resultDocumentId: 'd2' });
    expect(studies.find((s) => s.id === 's0').supersededAt).toBeTruthy();
  });

  it.each([['another study', 'u2'], ['the same study with more images', 'u1']])('already sent: %s changes nothing and waits', async (_n, uid) => {
    const { svc, studies, result, redo, results } = build(['o1'], [row()]);
    const send = (doc: string, n: number) => svc.recordGatewayStudy(CLINIC, { studyInstanceUid: uid, documentId: doc, imageCount: n }, order('o1') as any);
    await send('d2', 15);
    await send('d3', 16);
    expect(results.save).not.toHaveBeenCalled();
    expect(result.resultDocumentId).toBe('d1');
    expect(studies.find((s) => s.id === 's0').documentId).toBe('d1');
    expect(studies.filter((s) => s.reviewState === 'PENDING').map((s) => s.documentId)).toEqual(['d3']);
    expect(redo.notifyLateImages).toHaveBeenCalledTimes(1);
  });

  it('already sent: the gateway repeating itself is ignored', async () => {
    const { svc, studies, redo } = build(['o1'], [row()]);
    await svc.recordGatewayStudy(CLINIC, { studyInstanceUid: 'u1', documentId: 'd9', imageCount: 10 }, order('o1') as any);
    expect(studies).toHaveLength(1);
    expect(redo.notifyLateImages).not.toHaveBeenCalled();
  });

  it('the three decisions, taken once', async () => {
    const wait = () => ({ ...row(), id: 'w', studyInstanceUid: 'u2', documentId: 'd2', source: 'SCANNER', patientId: 'p', reviewState: 'PENDING' });
    const redo = build(['o1'], [wait(), row()]);
    await redo.svc.resolve(user, 'w', 'REDO');
    expect(redo.studies.find((s) => s.id === 'w').orderId).toBe('o2');
    expect(redo.result.resultDocumentId).toBe('d1');
    await expect(redo.svc.resolve(user, 'w', 'EXTRA')).rejects.toMatchObject({ response: { code: 'STUDY_ALREADY_RESOLVED' } });

    const extra = build(['o1'], [wait(), row()]);
    await extra.svc.resolve(user, 'w', 'EXTRA');
    expect(extra.studies.find((s) => s.id === 'w')).toMatchObject({ orderId: 'o1', reviewState: 'RESOLVED' });
    expect(extra.results.save).not.toHaveBeenCalled();

    const wrong = build(['o1'], [wait(), row()]);
    await wrong.svc.resolve(user, 'w', 'WRONG_EXAM');
    expect(wrong.studies.find((s) => s.id === 'w')).toMatchObject({ orderId: null, patientId: null });
  });
});
