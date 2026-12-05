import { BillingService } from './billing.service';
import { VisitBillingService } from './visit-billing.service';
import { invoice_status } from 'src/common/enum/all.enum';

/**
 * In-memory stand-in for the tables the money paths touch. Transactions run one after the
 * other (like the row lock does), so concurrent calls can be tested for double counting.
 */
function fakeDb() {
  const invoices: any[] = [];
  const items: any[] = [];
  const payments: any[] = [];
  const refunds: any[] = [];
  const prices: any[] = [];
  const seq = new Map<string, number>();
  let n = 0;
  const id = (p: string) => `${p}-${++n}`;
  const nameOf = (e: any) => String(e?.name ?? e);
  const tableOf = (e: any) => ({ InvoiceEntity: invoices, InvoiceItemEntity: items, BillingPaymentEntity: payments, PriceListEntity: prices } as any)[nameOf(e)];
  const matches = (row: any, where: any) =>
    Object.entries(where ?? {}).every(([k, v]: [string, any]) => {
      if (v && typeof v === 'object' && v._type === 'like') return String(row[k] ?? '').startsWith(String(v._value).replace(/%$/, ''));
      if (v && typeof v === 'object' && v._type === 'isNull') return row[k] == null;
      if (v && typeof v === 'object' && v._type === 'in') return v._value.includes(row[k]);
      return row[k] === v;
    });
  const query = async (sql: string, params: any[] = []) => {
    if (sql.includes('INSERT INTO billing_invoice_sequence')) { const k = `${params[0]}:${params[1]}`; if (!seq.has(k)) seq.set(k, 0); return []; }
    if (sql.includes('UPDATE billing_invoice_sequence')) { const k = `${params[0]}:${params[1]}`; seq.set(k, seq.get(k)! + 1); return [[{ last_seq: seq.get(k), prefix: 'INV' }], 1]; }
    if (sql.includes('FROM billing_invoice WHERE clinic_id = $1 AND invoice_number')) return invoices.filter((i) => i.invoiceNumber === params[1]).map(() => ({ 1: 1 }));
    if (sql.includes('SUM(amount), 0) AS received')) return [{ received: payments.filter((p) => p.invoiceId === params[0] && params[1].includes(p.status)).reduce((s, p) => s + Number(p.amount), 0) }];
    if (sql.includes('AS refunded')) return [{ refunded: refunds.filter((r) => r.invoiceId === params[0] && r.status === 'COMPLETED').reduce((s, r) => s + Number(r.amount), 0) }];
    if (sql.includes('FROM billing_refund WHERE payment_id')) return refunds.filter((r) => r.paymentId === params[0] && r.status !== 'REJECTED');
    if (sql.includes('FROM "user"')) return [];
    return [];
  };
  const save = async (e: any, obj: any) => {
    const t = tableOf(e);
    if (!obj.id) obj.id = id(nameOf(e));
    if (!obj.createdAt) obj.createdAt = new Date();
    if (nameOf(e) === 'BillingPaymentEntity' && !obj.paidAt) obj.paidAt = new Date();
    if (!t.includes(obj)) {
      const i = t.findIndex((x: any) => x.id === obj.id);
      if (i >= 0) t[i] = obj; else t.push(obj);
    }
    return obj;
  };
  let chain: Promise<unknown> = Promise.resolve();
  const manager: any = {
    query,
    create: (_e: any, o: any) => ({ ...o }),
    save,
    find: async (e: any, { where }: any) => tableOf(e).filter((r: any) => matches(r, where)),
    findOne: async (e: any, { where }: any) => tableOf(e).find((r: any) => matches(r, where)) ?? null,
    getRepository: (e: any) => repo(e),
    transaction: (cb: (m: any) => Promise<any>) => {
      const run = chain.then(() => cb(manager));
      chain = run.catch(() => undefined);
      return run;
    },
  };
  const repo = (e: any): any => ({
    manager,
    query,
    create: (o: any) => ({ ...o }),
    save: (o: any) => save(e, o),
    find: async ({ where }: any = {}) => tableOf(e).filter((r: any) => matches(r, where)),
    findOne: async ({ where }: any) => (Array.isArray(where) ? where : [where]).map((w: any) => tableOf(e).find((r: any) => matches(r, w))).find(Boolean) ?? null,
    remove: async (o: any) => { const t = tableOf(e); t.splice(t.indexOf(o), 1); },
    update: async (w: any, patch: any) => { const r = tableOf(e).filter((x: any) => matches(x, w)); r.forEach((x: any) => Object.assign(x, patch)); return { affected: r.length }; },
    createQueryBuilder: () => {
      const qb: any = { where: () => qb, andWhere: () => qb, orderBy: () => qb, getMany: async () => prices.filter((p) => p.isActive !== false) };
      return qb;
    },
  });
  const events = { emit: jest.fn() };
  const svc = new BillingService(
    repo({ name: 'InvoiceEntity' }), repo({ name: 'InvoiceItemEntity' }), repo({ name: 'PriceListEntity' }), repo({ name: 'BillingPaymentEntity' }),
    {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, events as any, {} as any,
  );
  return { svc, invoices, payments, prices, refunds, events, repo };
}

async function draftWithLines(svc: BillingService, lines: [string, number][]) {
  const inv = await svc.createInvoice('c1', 'u1', { patientId: 'p1', taxType: 'EXEMPT', isTaxExempt: true, taxRate: 0 } as any);
  for (const [d, price] of lines) await svc.addItem('c1', inv.id, { description: d, unitPrice: price, quantity: 1 } as any);
  return inv;
}

describe('billing: numbering and collection', () => {
  it('gives the number at finalize, in order, never to an empty invoice', async () => {
    const { svc } = fakeDb();
    const a = await draftWithLines(svc, [['Consultation', 3000]]);
    expect(a.invoiceNumber).toBeNull();
    const empty = await svc.createInvoice('c1', 'u1', {} as any);
    await expect(svc.finalizeInvoice('c1', empty.id, 'u1')).rejects.toThrow('INVOICE_EMPTY');
    const b = await draftWithLines(svc, [['ECG', 1500]]);
    const year = new Date().getFullYear();
    expect((await svc.finalizeInvoice('c1', b.id, 'u1')).invoiceNumber).toBe(`INV-${year}-0001`);
    expect((await svc.finalizeInvoice('c1', a.id, 'u1')).invoiceNumber).toBe(`INV-${year}-0002`);
    await expect(svc.finalizeInvoice('c1', a.id, 'u1')).rejects.toThrow('INVOICE_NOT_DRAFT');
  });

  it('finalizes a draft and takes a split payment in one go, with change for cash', async () => {
    const { svc, payments, events } = fakeDb();
    const inv = await draftWithLines(svc, [['Consultation', 3000], ['Échographie', 5000]]);
    const res = await svc.collect('c1', inv.id, 'u1', {
      payments: [{ amount: 3000, method: 'CASH' as any, cashReceived: 5000 }, { amount: 5000, method: 'CARD' as any, reference: 'TPE 12' }],
    });
    expect(res.finalized).toBe(true);
    expect(res.invoice.status).toBe(invoice_status.PAID);
    expect(Number(res.invoice.paidAmount)).toBe(8000);
    expect(res.invoice.invoiceNumber).toMatch(/^INV-/);
    expect(payments.map((p) => [p.method, p.amount, p.cashReceived])).toEqual([['CASH', 3000, 5000], ['CARD', 5000, null]]);
    expect(events.emit).toHaveBeenCalledWith('billing.invoice.finalized', expect.anything());
    expect(events.emit.mock.calls.filter(([e]) => e === 'billing.payment.confirmed')).toHaveLength(2);
  });

  it('refuses more than what is due and keeps partial payments right', async () => {
    const { svc } = fakeDb();
    const inv = await draftWithLines(svc, [['Consultation', 3000]]);
    await expect(svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 3000.01 }] })).rejects.toThrow('AMOUNT_EXCEEDS_DUE');
    const part = await svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 1000 }] });
    expect(part.invoice.status).toBe(invoice_status.PARTIALLY_PAID);
    await expect(svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 2500 }] })).rejects.toThrow('AMOUNT_EXCEEDS_DUE');
    const rest = await svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 2000 }] });
    expect(rest.invoice.status).toBe(invoice_status.PAID);
    await expect(svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 1 }] })).rejects.toThrow('INVOICE_NOT_PAYABLE');
  });

  it('records a resent request once, and two cashiers at the same time never double count', async () => {
    const { svc, payments } = fakeDb();
    const inv = await draftWithLines(svc, [['Consultation', 3000]]);
    await svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 1000 }], clientKey: 'k1' });
    const again = await svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 1000 }], clientKey: 'k1' });
    expect(payments).toHaveLength(1);
    expect(Number(again.invoice.paidAmount)).toBe(1000);

    const both = await Promise.allSettled([
      svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 2000 }] }),
      svc.collect('c1', inv.id, 'u2', { payments: [{ amount: 2000 }] }),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((both.find((r) => r.status === 'rejected') as PromiseRejectedResult).reason.message).toMatch(/AMOUNT_EXCEEDS_DUE|INVOICE_NOT_PAYABLE/); // the first one settled it
    expect(payments).toHaveLength(2);
    expect(Number((await svc.findInvoice('c1', inv.id)).paidAmount)).toBe(3000);
  });

  it('cancels a payment entered by mistake and settles the invoice again', async () => {
    const { svc, payments } = fakeDb();
    const inv = await draftWithLines(svc, [['Consultation', 3000]]);
    const { payments: [p] } = await svc.collect('c1', inv.id, 'u1', { payments: [{ amount: 3000 }] });
    await expect(svc.cancelPayment('c1', p.id, 'u1', '  ')).rejects.toThrow('REASON_REQUIRED');
    const res = await svc.cancelPayment('c1', p.id, 'u1', 'Mauvais patient');
    expect(res.payment!.status).toBe('CANCELLED');
    expect(res.invoice.status).toBe(invoice_status.FINALIZED);
    expect(Number(res.invoice.paidAmount)).toBe(0);
    await expect(svc.cancelPayment('c1', p.id, 'u1', 'encore')).rejects.toThrow('PAYMENT_NOT_VOIDABLE');
    expect(payments).toHaveLength(1); // kept for the audit trail
  });
});

describe('billing: one list of acts', () => {
  it("files a doctor's new act as PROPOSED, a manager's as ACTIVE, never twice", async () => {
    const { svc, prices } = fakeDb();
    const a = await svc.ensureAct('c1', 'doc-user', { name: 'Échographie  abdominale', price: 3500 }, false);
    expect(a).toMatchObject({ status: 'PROPOSED', proposedById: 'doc-user', unitPrice: 3500 });
    const same = await svc.ensureAct('c1', 'other', { name: 'echographie abdominale', price: 9999 }, false);
    expect(same.id).toBe(a.id);
    const fromCatalog = await svc.ensureAct('c1', 'owner', { name: 'ecg', code: 'ECG', price: 1500 }, true);
    expect(fromCatalog).toMatchObject({ serviceName: 'Électrocardiogramme (ECG)', serviceCode: 'ECG', status: 'ACTIVE', proposedById: null });
    expect(prices).toHaveLength(2);
  });
});

describe('visit invoice: who may do what', () => {
  function setup(opts: { isDoctor: boolean; manager: boolean }) {
    const billing: any = {
      createInvoice: jest.fn(async () => ({ id: 'inv-1' })),
      addItem: jest.fn(async () => ({})),
      updateItem: jest.fn(async () => ({})),
      getPriceList: jest.fn(async () => []),
      ensureAct: jest.fn(async (_c: string, _u: string, act: any, asManager: boolean) => ({ id: 'act-new', serviceName: act.name, unitPrice: act.price, status: asManager ? 'ACTIVE' : 'PROPOSED' })),
    };
    const access: any = { hasFacilityPermission: jest.fn(async () => opts.manager), resolveToClinicId: async (x: string) => x };
    const ds: any = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM visit v')) return [{ id: 'v1', patientId: 'p1', doctorId: 'd1', branchId: 'b1', clinicId: 'c1', doctorUserId: opts.isDoctor ? 'me' : 'someone', specialization: 'CARDIOLOGY' }];
        return [];
      }),
    };
    const invoiceRepo: any = { find: async () => [], findOne: async ({ where }: any) => (where.id === 'inv-1' ? { id: 'inv-1' } : null) };
    const priceRepo: any = { findOne: async ({ where }: any) => (where.id === 'tariff-ecg' ? { id: 'tariff-ecg', serviceName: 'ECG', unitPrice: '1500.00' } : null) };
    const svc = new VisitBillingService(billing, access, ds, invoiceRepo, priceRepo, { find: async () => [] } as any);
    return { svc, billing };
  }
  const me = { sub: 'me' };

  it('lets the visit doctor bill from the tariff list at the list price, nothing else', async () => {
    const { svc, billing } = setup({ isDoctor: true, manager: false });
    const view = await svc.addLine(me, 'v1', { priceListItemId: 'tariff-ecg', quantity: 2 } as any);
    expect(billing.addItem).toHaveBeenCalledWith('c1', 'inv-1', { description: 'ECG', unitPrice: 1500, priceListItemId: 'tariff-ecg', quantity: 2 });
    expect(view).toMatchObject({ specialty: 'CARDIOLOGY', canManage: false, canCollect: false });
    await expect(svc.addLine(me, 'v1', { description: 'Divers', unitPrice: 99 } as any)).rejects.toThrow('FREE_LINE_NOT_ALLOWED');
    await expect(svc.updateLine(me, 'v1', 'inv-1', 'item-1', { unitPrice: 1 } as any)).rejects.toThrow('PRICE_LOCKED');
    await svc.updateLine(me, 'v1', 'inv-1', 'item-1', { quantity: 3 } as any);
    expect(billing.updateItem).toHaveBeenCalledWith('c1', 'inv-1', 'item-1', { quantity: 3 });
    // a missing act is proposed to the facility, in the doctor's specialty
    await svc.addLine(me, 'v1', { newAct: { name: 'Holter ECG 24 h', price: 6000, code: 'HOLTER_ECG' } } as any);
    expect(billing.ensureAct).toHaveBeenCalledWith('c1', 'me', expect.objectContaining({ specialty: 'CARDIOLOGY' }), false);
  });

  it('lets billing staff change prices and add free lines; refuses anyone else', async () => {
    const mgr = setup({ isDoctor: false, manager: true });
    await mgr.svc.addLine(me, 'v1', { description: 'Divers', unitPrice: 99 } as any);
    expect(mgr.billing.addItem).toHaveBeenCalledWith('c1', 'inv-1', { description: 'Divers', unitPrice: 99, quantity: 1 });
    await mgr.svc.updateLine(me, 'v1', 'inv-1', 'item-1', { unitPrice: 1 } as any);
    const stranger = setup({ isDoctor: false, manager: false });
    await expect(stranger.svc.get(me, 'v1')).rejects.toThrow('Only the doctor of this visit or billing staff');
  });
});
