import { BadRequestException } from '@nestjs/common';
import { OrdersService } from '../orders.service';
import { ancillary_order_status, ancillary_order_type, destination_mode } from 'src/common/enum/all.enum';

/**
 * A patient may do a doctor's radiology request at any center: the center
 * finds it (code on the paper, or date of birth + phone / national ID) and
 * takes it over while nobody has started it.
 */
const CENTER_X = '11111111-1111-1111-1111-111111111111';
const CENTER_Z = '22222222-2222-2222-2222-222222222222';

function ctx(orders: any[], patients: any[] = []) {
  const updates: any[] = [];
  const events: any[] = [];
  const queries: Array<{ sql: string; params: any[] }> = [];
  const self: any = {
    logger: { log: jest.fn(), warn: jest.fn() },
    eventEmitter: { emit: jest.fn((name, payload) => events.push({ name, payload })) },
    patientRepo: { find: jest.fn(async () => patients) },
    orderRepo: {
      findOne: jest.fn(async ({ where }) => orders.find((o) => o.id === where.id) || null),
      update: jest.fn(async (id, patch) => {
        updates.push({ id, patch });
        Object.assign(orders.find((o) => o.id === id), patch);
      }),
      query: jest.fn(async (sql: string, params: any[] = []) => {
        queries.push({ sql, params });
        if (sql.includes('FROM ancillary_order o')) return orders.map((o) => ({ ...o, patientId: o.patientId }));
        if (sql.startsWith('SELECT name FROM clinic')) return [{ name: 'Centre Z' }];
        if (sql.includes('FROM clinic_staff')) return [{ user_id: 'staff-x' }];
        return [];
      }),
    },
  };
  return { self, updates, events, queries };
}

const order = (over: any = {}) => ({
  id: 'o1',
  type: ancillary_order_type.RADIOLOGY,
  destinationMode: destination_mode.SHIFFA_RADIOLOGY,
  destinationClinicId: CENTER_X,
  status: ancillary_order_status.SCHEDULED,
  accessionNumber: 'RAD26ABC',
  requesterId: 'doctor-user',
  patientId: 'p1',
  scheduledFor: new Date(),
  examId: 'exam-x',
  ...over,
});

const find = OrdersService.prototype.findMovableRadiologyRequests;
const take = OrdersService.prototype.takeOverRadiologyRequest;

describe('Radiology request: find from any center', () => {
  it('needs the code, the phone number or the full name', async () => {
    const { self } = ctx([]);
    await expect(find.call(self, CENTER_Z, {})).rejects.toBeInstanceOf(BadRequestException);
    await expect(find.call(self, CENTER_Z, { name: 'Amina' })).rejects.toBeInstanceOf(BadRequestException); // one word
    await expect(find.call(self, CENTER_Z, { birthDate: '1990-01-01' })).rejects.toBeInstanceOf(BadRequestException); // nothing to match
  });

  it('finds by full name (after decryption), in any order', async () => {
    const patients = [{ id: 'p1', firstName: 'Amina', lastName: 'Zerrouki', phoneNumber: '0555123456', dateOfBirth: '1990-01-01' }];
    const { self } = ctx([order()], patients);
    expect(await find.call(self, CENTER_Z, { name: 'zerrouki amina' })).toHaveLength(1);
    expect(await find.call(self, CENTER_Z, { name: 'amina kaci' })).toHaveLength(0);
  });

  it('only searches requests that may move (doctor requests, not started)', async () => {
    const { self, queries } = ctx([]);
    await find.call(self, CENTER_Z, { code: 'RAD26ABC' });
    const q = queries[0];
    expect(q.sql).toContain(`o.status IN ('SUBMITTED', 'SCHEDULED')`);
    expect(q.params[0]).toEqual(['PATIENT', 'EXTERNAL', 'SHIFFA_RADIOLOGY']);
  });

  it('matches the phone after decryption (names come decrypted)', async () => {
    const patients = [{ id: 'p1', firstName: 'Amina', lastName: 'B', phoneNumber: '+213 555 12 34 56', dateOfBirth: '1990-01-01' }];
    const { self } = ctx([order()], patients);
    const hit = await find.call(self, CENTER_Z, { phone: '0555123456' });
    expect(hit).toHaveLength(1);
    expect(hit[0].patient).toMatchObject({ firstName: 'Amina', birthYear: 1990 });
    expect(hit[0].alreadyHere).toBe(false);
    const miss = await find.call(self, CENTER_Z, { phone: '0666000000' });
    expect(miss).toHaveLength(0);
  });
});

describe('Radiology request: take over', () => {
  it('moves it to this center, releases the booking elsewhere, tells the doctor and the old center', async () => {
    const o = order();
    const { self, events } = ctx([o]);
    await take.call(self, 'o1', CENTER_Z, 'reception-z');
    expect(o).toMatchObject({
      destinationClinicId: CENTER_Z,
      destinationMode: destination_mode.SHIFFA_RADIOLOGY,
      status: ancillary_order_status.SUBMITTED,
      scheduledFor: null,
      examId: null,
    });
    expect(events[0].name).toBe('order.transferred');
    expect(events[0].payload.recipientIds).toEqual(['doctor-user', 'staff-x']);
  });

  it('is refused once another center has started the exam', async () => {
    const { self } = ctx([order({ status: ancillary_order_status.RECEIVED })]);
    await expect(take.call(self, 'o1', CENTER_Z, 'u')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never moves an exam a center created itself', async () => {
    for (const mode of [destination_mode.INTERNAL, destination_mode.PAPER_REFERRAL]) {
      const { self } = ctx([order({ destinationMode: mode, status: ancillary_order_status.SUBMITTED })]);
      await expect(take.call(self, 'o1', CENTER_Z, 'u')).rejects.toBeInstanceOf(BadRequestException);
    }
  });

  it('a paper request (no center yet) is simply claimed', async () => {
    const o = order({ destinationMode: destination_mode.EXTERNAL, destinationClinicId: null, status: ancillary_order_status.SUBMITTED });
    const { self, events } = ctx([o]);
    await take.call(self, 'o1', CENTER_Z, 'u');
    expect(o.destinationClinicId).toBe(CENTER_Z);
    expect(events[0].payload.recipientIds).toEqual(['doctor-user']);
  });
});
