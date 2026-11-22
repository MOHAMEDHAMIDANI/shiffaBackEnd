jest.mock('src/service_request/service_request.service', () => ({ ServiceRequestService: class {} }));
jest.mock('src/patient/patient.service', () => ({ PatientService: class {} }));

import { ConflictException, ForbiddenException } from '@nestjs/common';
import { InpatientService } from './inpatient.service';
import { HospitalService } from 'src/hospital/hospital.service';
import { InpatientAdmissionEntity } from './entity/inpatient_admission.entity';
import { BedEntity } from 'src/hospital/entity/bed.entity';
import { BedAssignmentEntity } from 'src/hospital/entity/bed_assignment.entity';
import { DepartmentEntity } from 'src/hospital/entity/department.entity';
import { bed_status, FacilityType, inpatient_status } from 'src/common/enum/all.enum';
import { FacilityTypeGuard } from 'src/common/guards/facility-type.guard';

const HOSP = 'hosp-1';
const SVC = 'svc-1';

/** In-memory tables + a fake transaction manager good enough for the bed flows. */
function world(beds: Record<string, { status: bed_status; isActive?: boolean }>) {
  const db = {
    beds: Object.fromEntries(
      Object.entries(beds).map(([id, b]) => [id, { id, isActive: true, ...b }]),
    ) as Record<string, any>,
    assignments: [] as any[],
    admissions: [] as any[],
  };
  const match = (row: any, where: any) =>
    Object.entries(where).every(([k, v]: any) =>
      v && typeof v === 'object' && v._type === 'isNull' ? row[k] == null : row[k] === v,
    );
  let seq = 0;
  const repos = new Map<any, any>([
    [BedEntity, {
      findOne: async ({ where }: any) => db.beds[where.id] ?? null,
      update: async (id: string, patch: any) => Object.assign(db.beds[id], patch),
    }],
    [BedAssignmentEntity, {
      findOne: async ({ where }: any) => db.assignments.find((a) => match(a, where)) ?? null,
      create: (a: any) => a,
      save: async (a: any) => {
        if (!a.id) {
          if (db.assignments.some((x) => x.bedId === a.bedId && x.dischargeDate == null)) {
            throw Object.assign(new Error('dup'), { code: '23505' });
          }
          a.id = `as-${++seq}`;
          db.assignments.push(a);
        }
        return a;
      },
    }],
    [InpatientAdmissionEntity, {
      findOne: async ({ where }: any) => db.admissions.find((a) => match(a, where)) ?? null,
      save: async (a: any) => {
        if (!a.id) { a.id = `adm-${++seq}`; db.admissions.push(a); }
        return a;
      },
    }],
    [DepartmentEntity, { findOne: async () => ({ id: SVC, clinicId: HOSP, isActive: true }) }],
  ]);
  const m: any = {
    getRepository: (e: any) => repos.get(e),
    query: async () => [],
    transaction: async (fn: any) => fn(m),
  };

  const events: any[] = [];
  const eventEmitter: any = { emit: (name: string, p: any) => events.push({ name, ...p }) };
  const serviceRequests: any = { cancelTask: jest.fn() };
  const dataSource: any = { transaction: m.transaction, manager: { ...m, find: async () => [] } };
  const hospital = new HospitalService(
    null as any, null as any, null as any, null as any, null as any,
    dataSource, eventEmitter, null as any, serviceRequests,
  );
  jest.spyOn(hospital, 'bedLocation').mockImplementation(async (_m, bedId) => ({
    bedNumber: bedId.toUpperCase(), roomNumber: '101', wardId: 'w1', wardName: 'A',
    serviceId: SVC, clinicId: HOSP,
  }));

  const admissionRepo: any = {
    manager: m,
    create: (a: any) => ({ ...a }),
    save: (a: any) => repos.get(InpatientAdmissionEntity).save(a),
  };
  const svc = new InpatientService(admissionRepo, eventEmitter, hospital);
  return { db, svc, hospital, events };
}

const admitDto = (bedId: string) => ({
  patientId: 'p1', doctorId: 'd1', admissionDate: new Date().toISOString(), bedId,
});

describe('Admission ↔ bed', () => {
  it('admitting takes the bed and fills room / bed numbers and service', async () => {
    const { db, svc } = world({ b1: { status: bed_status.AVAILABLE } });
    const adm = await svc.admit(HOSP, 'u1', admitDto('b1') as any);
    expect(db.beds.b1.status).toBe(bed_status.OCCUPIED);
    expect(db.assignments[0]).toMatchObject({ bedId: 'b1', admissionId: adm.id, patientId: 'p1' });
    expect(adm).toMatchObject({ bedId: 'b1', bedNumber: 'B1', roomNumber: '101', serviceId: SVC });
  });

  it('a second admission cannot take an occupied bed', async () => {
    const { svc } = world({ b1: { status: bed_status.AVAILABLE } });
    await svc.admit(HOSP, 'u1', admitDto('b1') as any);
    await expect(svc.admit(HOSP, 'u1', { ...admitDto('b1'), patientId: 'p2' } as any)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('the unique open-assignment index wins a race (status still AVAILABLE)', async () => {
    const { db, hospital } = world({ b1: { status: bed_status.AVAILABLE } });
    db.assignments.push({ id: 'x', bedId: 'b1', dischargeDate: null });
    // Simulate the other transaction committing between our check and insert.
    const m: any = (hospital as any).dataSource;
    const orig = db.assignments.slice();
    db.assignments.length = 0;
    const p = hospital.occupyBed(
      {
        getRepository: (e: any) => {
          const r = m.manager.getRepository(e);
          if (e !== BedAssignmentEntity) return r;
          return { ...r, findOne: async () => null, save: async (a: any) => { db.assignments.push(...orig); return r.save(a); } };
        },
      } as any,
      { bedId: 'b1', patientId: 'p2' },
    );
    await expect(p).rejects.toBeInstanceOf(ConflictException);
  });

  it('a bed in cleaning or maintenance cannot be taken', async () => {
    const { svc } = world({ b1: { status: bed_status.CLEANING } });
    await expect(svc.admit(HOSP, 'u1', admitDto('b1') as any)).rejects.toBeInstanceOf(ConflictException);
  });

  it('transfer frees the old bed (cleaning) and takes the new one', async () => {
    const { db, svc } = world({ b1: { status: bed_status.AVAILABLE }, b2: { status: bed_status.AVAILABLE } });
    const adm = await svc.admit(HOSP, 'u1', admitDto('b1') as any);
    const moved = await svc.transfer(adm.clinicId, adm.id, 'u1', { bedId: 'b2' });
    expect(db.beds.b1.status).toBe(bed_status.CLEANING);
    expect(db.beds.b2.status).toBe(bed_status.OCCUPIED);
    expect(moved).toMatchObject({ bedId: 'b2', bedNumber: 'B2' });
    expect(db.assignments.filter((a) => a.dischargeDate == null).map((a) => a.bedId)).toEqual(['b2']);
  });

  it('discharging the admission frees the bed', async () => {
    const { db, svc } = world({ b1: { status: bed_status.AVAILABLE } });
    const adm = await svc.admit(HOSP, 'u1', admitDto('b1') as any);
    const out = await svc.discharge(adm.clinicId, adm.id, 'u1', 'ok');
    expect(out.status).toBe(inpatient_status.DISCHARGED);
    expect(db.beds.b1.status).toBe(bed_status.CLEANING);
    expect(db.assignments[0].dischargeDate).toBeInstanceOf(Date);
  });

  it('discharging the bed discharges the admission', async () => {
    const { db, svc, hospital } = world({ b1: { status: bed_status.AVAILABLE } });
    const adm = await svc.admit(HOSP, 'u1', admitDto('b1') as any);
    await hospital.dischargeBed(db.assignments[0].id, 'u2');
    expect(db.admissions[0]).toMatchObject({ id: adm.id, status: inpatient_status.DISCHARGED, dischargedById: 'u2' });
    expect(db.beds.b1.status).toBe(bed_status.CLEANING);
  });
});

describe('FacilityTypeGuard', () => {
  const ctx = (request: any): any => ({
    getHandler: () => null,
    getClass: () => null,
    switchToHttp: () => ({ getRequest: () => request }),
  });
  const guard = (rows: any[]) =>
    new FacilityTypeGuard(
      { getAllAndOverride: () => [FacilityType.HOSPITAL] } as any,
      { query: async () => rows } as any,
    );

  it('lets a hospital through', async () => {
    await expect(guard([{ own: 'HOSPITAL' }]).canActivate(ctx({ clinicId: 'c', user: { role: 'HOSPITAL_OWNER' } }))).resolves.toBe(true);
  });
  it("lets a hospital's internal facility through", async () => {
    await expect(guard([{ own: 'PHARMACY', parent: 'HOSPITAL' }]).canActivate(ctx({ clinicId: 'c', user: {} }))).resolves.toBe(true);
  });
  it('blocks a clinic', async () => {
    await expect(guard([{ own: 'CLINIC' }]).canActivate(ctx({ clinicId: 'c', user: { role: 'CLINIC_OWNER' } }))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it('blocks when the facility is unknown', async () => {
    await expect(guard([]).canActivate(ctx({ user: {} }))).rejects.toBeInstanceOf(ForbiddenException);
  });
});
