import { ExamRedoService } from './exam-redo.service';

const first = { id: 'o1', type: 'RADIOLOGY', status: 'COMPLETED', requesterId: 'doc', clinicId: 'c', destinationClinicId: 'c', accessionNumber: 'N1', patientId: 'p' };

function build(o: { status?: string; sent?: boolean; open?: boolean; team?: boolean; reader?: boolean } = {}) {
  const orders: any = { createOrder: jest.fn(async (d: any) => ({ ...d, id: 'o2', accessionNumber: 'N2' })), updateOrderStatus: jest.fn() };
  const emit = jest.fn();
  const sql: string[] = [];
  const query = async (q: string) => {
    sql.push(q);
    if (q.includes('SELECT 1 FROM ancillary_order o')) return o.sent ? [1] : [];
    if (q.includes('FROM clinic_staff')) return [{ user_id: 'tech', role: 'STAFF', permissions: '{PERFORM_IMAGING}', role_permissions: null }];
    return [];
  };
  const db: any = {
    query,
    transaction: (f: any) => f({ query }),
    getRepository: () => ({
      findOne: async ({ where }: any) => (where.repeatOfOrderId ? (o.open ? { id: 'o9' } : null) : where.id ? { ...first, status: o.status ?? first.status } : null),
    }),
  };
  const access: any = { canActOnImagingOrder: async () => !!o.team, getFacilityDoctorId: async () => (o.reader ? 'd' : null) };
  return { svc: new ExamRedoService(db, orders, access, { emit } as any), orders, emit, sql };
}
const code = (p: Promise<any>) => p.then((r) => r.mode, (e) => e.getResponse().code);

describe('redo an exam', () => {
  it('needs a reason', async () => {
    expect(await code(build().svc.redo('o1', { sub: 'doc' }, '  '))).toBe('REDO_REASON_REQUIRED');
  });

  it('not sent: same exam back in progress, images kept as replaced, imaging team only', async () => {
    const t = build({ status: 'RESULT_READY', team: true });
    expect(await code(t.svc.redo('o1', { sub: 'tech' }, 'moved'))).toBe('SAME_EXAM');
    expect(t.orders.updateOrderStatus).toHaveBeenCalledWith('o1', 'IN_PROGRESS', 'tech', 'moved');
    expect(t.orders.createOrder).not.toHaveBeenCalled();
    expect(t.sql.some((q) => /DELETE/i.test(q))).toBe(false);
    expect(await code(build({ status: 'RESULT_READY' }).svc.redo('o1', { sub: 'doc' }, 'x'))).toBe('IMAGING_TEAM_ONLY');
    expect(await code(build({ status: 'IN_PROGRESS', team: true }).svc.redo('o1', { sub: 't' }, 'x'))).toBe('REDO_NO_IMAGES_YET');
  });

  it('sent: a linked exam, the first is not written to; the staff learns the reason', async () => {
    const t = build({ sent: true });
    expect(await code(t.svc.redo('o1', { sub: 'doc' }, 'blurry'))).toBe('NEW_EXAM');
    expect(t.orders.createOrder.mock.calls[0][0]).toMatchObject({ repeatOfOrderId: 'o1', repeatReason: 'blurry', requesterId: 'doc' });
    expect(t.sql.some((q) => q.includes('UPDATE'))).toBe(false);
    expect(t.emit).toHaveBeenCalledWith('order.redo_requested', expect.objectContaining({ recipientIds: ['tech'], orderId: 'o2' }));
  });

  it('sent, started by the center: the requesting doctor is told', async () => {
    const t = build({ sent: true, reader: true });
    await t.svc.redo('o1', { sub: 'rad' }, 'blurry');
    expect(t.emit).toHaveBeenCalledWith('order.redo_planned', expect.objectContaining({ recipientIds: ['doc'] }));
  });

  it('sent: refused to others, and while a redo is open', async () => {
    expect(await code(build({ sent: true, team: true }).svc.redo('o1', { sub: 'tech' }, 'x'))).toBe('REDO_DOCTOR_ONLY');
    expect(await code(build({ sent: true, open: true }).svc.redo('o1', { sub: 'doc' }, 'x'))).toBe('REDO_ALREADY_OPEN');
  });
});
