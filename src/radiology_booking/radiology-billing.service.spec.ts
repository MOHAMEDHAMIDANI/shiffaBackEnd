import { RadiologyBillingService } from './radiology-billing.service';

function make(price: number | null, convention?: { coveragePct: number; capPerExam: number | null }) {
  const order = { id: 'o1', examId: 'e1', patientId: 'p1' };
  const orderRepo: any = { findOne: async () => order };
  const examRepo: any = { findOne: async () => ({ id: 'e1', clinicId: 'c1', name: 'Scanner', price }) };
  const conventionRepo: any = {
    findOne: async () => (convention ? { id: 'cv1', clinicId: 'c1', isActive: true, ...convention } : null),
  };
  const dataSource: any = { query: async () => [] };
  return new RadiologyBillingService(conventionRepo, examRepo, orderRepo, {} as any, dataSource, {} as any);
}

describe('RadiologyBillingService.quote', () => {
  it('patient pays the full price without a convention', async () => {
    const q = await make(4000).quote('c1', 'o1');
    expect(q).toMatchObject({ price: 4000, conventionAmount: 0, patientAmount: 4000 });
  });

  it('applies the convention percentage', async () => {
    const q = await make(4000, { coveragePct: 80, capPerExam: null }).quote('c1', 'o1', undefined, 'cv1');
    expect(q).toMatchObject({ conventionAmount: 3200, patientAmount: 800 });
  });

  it('caps the covered amount per exam', async () => {
    const q = await make(4000, { coveragePct: 80, capPerExam: 3000 }).quote('c1', 'o1', undefined, 'cv1');
    expect(q).toMatchObject({ conventionAmount: 3000, patientAmount: 1000 });
  });

  it('rounds to the cent', async () => {
    const q = await make(1000, { coveragePct: 33.33, capPerExam: null }).quote('c1', 'o1', undefined, 'cv1');
    expect(q.conventionAmount).toBe(333.3);
    expect(q.patientAmount).toBe(666.7);
  });

  it('reports a missing price instead of billing 0', async () => {
    const q = await make(null).quote('c1', 'o1');
    expect(q.price).toBeNull();
    expect(q.patientAmount).toBeNull();
  });
});
