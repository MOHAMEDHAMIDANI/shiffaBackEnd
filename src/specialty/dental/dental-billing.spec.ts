import { randomUUID } from 'crypto';
import { DentalService } from './dental.service';

/** In-memory plans + invoice lines: "billed" is read from the invoice lines, never stored on the plan. */
function setup() {
  const plans: any[] = [];
  const planRepo: any = {
    create: (d: any) => ({ ...d }),
    save: async (p: any) => { if (!p.id) p.id = randomUUID(); if (!plans.includes(p)) plans.push(p); return p; },
    findOne: async ({ where }: any) => plans.find((p) => p.id === where.id && p.patientId === where.patientId && p.branchId === where.branchId) ?? null,
    find: async ({ where }: any) => plans.filter((p) => p.patientId === where.patientId && p.branchId === where.branchId),
    remove: async () => undefined,
  };
  /** invoice lines tied to a dental act: actId -> invoice */
  const lines = new Map<string, string>();
  const ds: any = {
    query: jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM billing_invoice_item')) {
        return (params[0] as string[]).filter((id) => lines.has(id)).map((id) => ({ actId: id, invoiceId: lines.get(id), invoiceNumber: null, invoiceStatus: 'DRAFT' }));
      }
      if (sql.includes('FROM visit')) return params[1] === 'pat-1' ? [{ id: params[0] }] : [];
      return [];
    }),
  };
  const none: any = {};
  const svc = new DentalService(none, planRepo, none, none, none, none, ds, none, none);
  return { svc, lines };
}

describe('dental treatment plan and the visit invoice', () => {
  it('computes totals and locks an act once it is on an invoice', async () => {
    const { svc, lines } = setup();
    const plan = await svc.createPlan('pat-1', 'br-1', 'user-1', {
      title: 'Plan',
      procedures: [
        { procedureName: 'Composite', teeth: [36], estimatedCost: 6000, insuranceCoverage: 1000, phase: 2, status: 'completed' },
        { procedureName: 'Couronne', teeth: [46], estimatedCost: 35000, phase: 3 },
        { procedureName: 'Contrôle', estimatedCost: 1500, phase: 4, status: 'skipped' },
      ],
    } as any);
    expect(Number(plan.totalEstimatedCost)).toBe(41000);
    expect(Number(plan.patientCost)).toBe(40000);
    expect(plan.completionPct).toBe(50);
    const [done] = plan.procedures as any[];
    // the act went on an invoice (billed from the consultation)
    lines.set(done.id, 'inv-1');

    // the plan now shows the act billed (read from the invoice lines)
    const again = await svc.getPlan('pat-1', 'br-1', plan.id);
    expect((again.procedures as any[])[0].invoiceId).toBe('inv-1');

    // a billed act stays done at its price, and the plan cannot be deleted
    const acts = (again.procedures as any[]).map((p) => ({ ...p }));
    await expect(svc.updatePlan('pat-1', 'br-1', plan.id, 'user-1', { procedures: acts.map((p, i) => (i === 0 ? { ...p, status: 'pending' } : p)) } as any)).rejects.toThrow('ACT_ALREADY_BILLED');
    await expect(svc.updatePlan('pat-1', 'br-1', plan.id, 'user-1', { procedures: acts.map((p, i) => (i === 0 ? { ...p, estimatedCost: 5000 } : p)) } as any)).rejects.toThrow('ACT_ALREADY_BILLED');
    await expect(svc.updatePlan('pat-1', 'br-1', plan.id, 'user-1', { procedures: acts.slice(1) } as any)).rejects.toThrow('ACT_ALREADY_BILLED');
    const kept = await svc.updatePlan('pat-1', 'br-1', plan.id, 'user-1', { procedures: acts.map((p, i) => (i === 1 ? { ...p, status: 'completed' } : p)) } as any);
    expect((kept.procedures as any[])[0].invoiceId).toBe('inv-1');
    expect((kept.procedures as any[])[1].invoiceId).toBeUndefined();
    await expect(svc.deletePlan('pat-1', 'br-1', plan.id)).rejects.toThrow('ACT_ALREADY_BILLED');
  });
});
