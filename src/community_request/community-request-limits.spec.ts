import { HttpException } from '@nestjs/common';
import { compatibleDonors, normalizeBloodType } from './blood-compatibility';
import { CommunityRequestService } from './community-request.service';

describe('blood compatibility', () => {
  it('O- gives to everyone, AB+ receives from everyone', () => {
    for (const t of ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']) {
      expect(compatibleDonors(t)).toContain('O-');
    }
    expect(compatibleDonors('AB+')).toHaveLength(8);
    expect(compatibleDonors('O-')).toEqual(['O-']);
  });

  it('A+ receives from A+, A-, O+, O- only', () => {
    expect(compatibleDonors('A+').sort()).toEqual(['A+', 'A-', 'O+', 'O-'].sort());
    expect(compatibleDonors('A+')).not.toContain('B+');
  });

  it('negative patients never get positive blood', () => {
    for (const t of ['O-', 'A-', 'B-', 'AB-']) {
      expect(compatibleDonors(t).every((d) => d.endsWith('-'))).toBe(true);
    }
  });

  it('normalizes input', () => {
    expect(normalizeBloodType(' ab+ ')).toBe('AB+');
    expect(normalizeBloodType('C+')).toBeNull();
    expect(normalizeBloodType(undefined)).toBeNull();
    expect(compatibleDonors('X')).toEqual([]);
  });
});

describe('CommunityRequestService limits and caps', () => {
  const user = { id: 'u1', firstName: 'A', lastName: 'B' };

  function build(opts: { countBlood24h?: number; countActive?: number; countOther24h?: number; donors?: number } = {}) {
    const requestRepo: any = {
      count: jest.fn(async ({ where }: any) => {
        if (where.status) return opts.countActive ?? 0;
        if (where.category === 'BLOOD_DONATION') return opts.countBlood24h ?? 0;
        return opts.countOther24h ?? 0;
      }),
      create: jest.fn((x) => ({ ...x })),
      save: jest.fn(async (x) => ({ id: 'req1', ...x })),
    };
    const rows = Array.from({ length: opts.donors ?? 0 }, (_, i) => ({ userId: `d${i}` }));
    const qb: any = {};
    for (const m of ['innerJoin', 'leftJoin', 'select', 'where', 'andWhere', 'addSelect', 'orderBy', 'limit']) {
      qb[m] = jest.fn(() => qb);
    }
    qb.getRawMany = jest.fn(async () => rows);
    const patientRepo: any = { createQueryBuilder: jest.fn(() => qb) };
    const userRepo: any = { findOne: jest.fn(async () => user) };
    const emitter: any = { emit: jest.fn() };
    const counters = new Map<string, number>();
    const cache: any = {
      incr: jest.fn(async (k: string) => {
        counters.set(k, (counters.get(k) ?? 0) + 1);
        return counters.get(k);
      }),
      expire: jest.fn(async () => 1),
    };
    const storage: any = { getPublicUrl: jest.fn(() => '') };
    const svc = new CommunityRequestService(requestRepo, {} as any, patientRepo, userRepo, emitter, storage, cache);
    return { svc, emitter, qb, cache };
  }

  const blood = (bloodType?: string) => ({
    category: 'BLOOD_DONATION',
    title: 'Urgent',
    urgency: 'CRITICAL',
    wilaya: '16',
    latitude: 36.7,
    longitude: 3.05,
    metadata: bloodType ? { bloodType } : {},
  });

  it('refuses a 3rd blood request within 24 h (429)', async () => {
    const { svc } = build({ countBlood24h: 2 });
    await expect(svc.createRequest('u1', blood('A+'))).rejects.toMatchObject({ status: 429 });
  });

  it('refuses a 4th active blood request', async () => {
    const { svc } = build({ countActive: 3 });
    await expect(svc.createRequest('u1', blood('A+'))).rejects.toBeInstanceOf(HttpException);
  });

  it('requires the blood type', async () => {
    const { svc } = build();
    await expect(svc.createRequest('u1', blood())).rejects.toMatchObject({ status: 400 });
  });

  it('targets compatible donors and caps emails at 300 (in-app up to 2000)', async () => {
    const { svc, emitter, qb } = build({ donors: 2500 });
    await (svc as any).broadcastByLocationThenWilaya({
      id: 'req1',
      requester_id: 'u1',
      category: 'BLOOD_DONATION',
      urgency: 'CRITICAL',
      title: 'Urgent',
      wilaya: '16',
      latitude: 36.7,
      longitude: 3.05,
      metadata: { bloodType: 'A+' },
    });
    const donorFilter = qb.andWhere.mock.calls.find((c: any[]) => String(c[0]).includes('bloodType IN'));
    expect(donorFilter[1].donorTypes.sort()).toEqual(['A+', 'A-', 'O+', 'O-'].sort());

    const events = emitter.emit.mock.calls.map((c: any[]) => c[1]);
    const inApp = events.filter((e: any) => e.channels.includes('IN_APP')).flatMap((e: any) => e.recipientIds);
    const email = events.filter((e: any) => e.channels.includes('EMAIL')).flatMap((e: any) => e.recipientIds);
    expect(inApp).toHaveLength(2000);
    expect(email).toHaveLength(300);
    expect(events.every((e: any) => e.groupKey?.startsWith('community:req1'))).toBe(true);
    expect(events.filter((e: any) => e.channels.includes('EMAIL')).every((e: any) => e.bulk)).toBe(true);
    expect(events[0].data.link).toBe('/entraide?request=req1');
  }, 30000);

  it('a donor gets at most 3 blood emails a day', async () => {
    const { svc, emitter } = build({ donors: 1 });
    const req = (id: string) => ({
      id, requester_id: 'u1', category: 'BLOOD_DONATION', urgency: 'NORMAL', title: 't',
      latitude: 36.7, longitude: 3.05, metadata: { bloodType: 'O+' },
    });
    for (const id of ['r1', 'r2', 'r3', 'r4']) await (svc as any).broadcastByLocationThenWilaya(req(id));
    const emails = emitter.emit.mock.calls.map((c: any[]) => c[1]).filter((e: any) => e.channels.includes('EMAIL'));
    expect(emails).toHaveLength(3);
  });
});
