import { ConflictException } from '@nestjs/common';

// heavy services (pg-boss / ESM chains) are not used by the archive rules
jest.mock('src/service_request/service_request.service', () => ({ ServiceRequestService: class {} }));
jest.mock('src/patient/patient.service', () => ({ PatientService: class {} }));

import { HospitalService } from './hospital.service';
import { BedEntity } from './entity/bed.entity';
import { RoomEntity } from './entity/room.entity';
import { WardEntity } from './entity/ward.entity';

/**
 * Archiving a room / ward: free beds go with it (an "empty" room used to be refused because
 * its free beds are active); refused only while a patient is still in one of its beds.
 */
describe('HospitalService — archive room / ward', () => {
  function build(opts: { room?: any; ward?: any; withPatients: number }) {
    const updates: Array<{ entity: any; ids: any; data: any }> = [];
    const manager = {
      getRepository: (entity: any) => ({
        update: async (ids: any, data: any) => {
          updates.push({ entity, ids, data });
        },
      }),
    };
    const dataSource: any = {
      query: jest.fn(async () => [{ n: opts.withPatients }]),
      transaction: async (fn: any) => fn(manager),
    };
    const roomRepo: any = { findOne: async () => opts.room ?? null };
    const wardRepo: any = { findOne: async () => opts.ward ?? null };
    const svc = new HospitalService({} as any, wardRepo, roomRepo, {} as any, {} as any, dataSource, {} as any, {} as any, {} as any);
    return { svc, updates, dataSource };
  }

  it('archives an empty room together with its free beds', async () => {
    const { svc, updates } = build({ room: { id: 'r1', beds: [{ id: 'b1', isActive: true }, { id: 'b2', isActive: true }] }, withPatients: 0 });
    await svc.deleteRoom('r1');
    expect(updates).toEqual([
      { entity: BedEntity, ids: ['b1', 'b2'], data: { isActive: false } },
      { entity: RoomEntity, ids: 'r1', data: { isActive: false } },
    ]);
  });

  it('refuses a room while a patient is in one of its beds', async () => {
    const { svc, updates } = build({ room: { id: 'r1', beds: [{ id: 'b1', isActive: true }] }, withPatients: 1 });
    await expect(svc.deleteRoom('r1')).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.deleteRoom('r1')).rejects.toMatchObject({ response: { code: 'ROOM_HAS_PATIENTS' } });
    expect(updates).toEqual([]);
  });

  it('archives a ward with its rooms and free beds; refuses it with a patient inside', async () => {
    const ward = { id: 'w1', rooms: [{ id: 'r1', beds: [{ id: 'b1' }] }, { id: 'r2', beds: [] }] };
    const ok = build({ ward, withPatients: 0 });
    await ok.svc.deleteWard('w1');
    expect(ok.updates.map((u) => u.entity)).toEqual([BedEntity, RoomEntity, WardEntity]);
    expect(ok.updates[1].ids).toEqual(['r1', 'r2']);

    const busy = build({ ward, withPatients: 2 });
    await expect(busy.svc.deleteWard('w1')).rejects.toMatchObject({ response: { code: 'WARD_HAS_PATIENTS' } });
    expect(busy.updates).toEqual([]);
  });
});
