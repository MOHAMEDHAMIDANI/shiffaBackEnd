import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { HospitalServicesService } from './hospital-services.service';
import { ServiceMemberEntity, service_member_role } from './entity/service_member.entity';
import { DepartmentEntity } from './entity/department.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicStaffEntity } from 'src/clinic_staff/entity/clinic_staff.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { department_type, FacilityType } from 'src/common/enum/all.enum';

const HOSP = '11111111-1111-4111-8111-111111111111';
const SVC = '22222222-2222-4222-8222-222222222222';
const DOC = '33333333-3333-4333-8333-333333333333';
const STAFF = '44444444-4444-4444-8444-444444444444';

function build(opts: {
  facilityType?: FacilityType;
  doctor?: any;
  worksAt?: boolean;
  staff?: any;
  existing?: any;
} = {}) {
  const deptUpdates: any[] = [];
  const memberSaves: any[] = [];
  const headDemotions: any[] = [];

  const deptRepo: any = {
    findOne: jest.fn().mockResolvedValue({ id: SVC, clinicId: HOSP }),
    create: jest.fn((d) => d),
    save: jest.fn((d) => Promise.resolve({ id: SVC, ...d })),
    update: jest.fn((id, d) => { deptUpdates.push({ id, d }); return Promise.resolve(); }),
  };
  const memberRow = (m: any) => ({ doctor: opts.doctor ?? null, staff: opts.staff ?? null, ...m });
  const memberRepo: any = {
    findOne: jest.fn(({ where }) =>
      Promise.resolve(where.userId ? opts.existing ?? null : memberRow(memberSaves[memberSaves.length - 1] ?? {})),
    ),
    create: jest.fn((m) => m),
    save: jest.fn((m) => { const row = { id: 'm1', ...m }; memberSaves.push(row); return Promise.resolve(row); }),
    createQueryBuilder: jest.fn(() => {
      const qb: any = {
        update: () => qb,
        set: (v: any) => { headDemotions.push(v); return qb; },
        where: () => qb,
        execute: () => Promise.resolve(),
      };
      return qb;
    }),
  };
  const repos = new Map<any, any>([
    [ClinicEntity, { findOne: jest.fn().mockResolvedValue({ id: HOSP, facilityType: opts.facilityType ?? FacilityType.HOSPITAL }) }],
    [DoctorEntity, { findOne: jest.fn().mockResolvedValue(opts.doctor ?? null) }],
    [ClinicStaffEntity, { findOne: jest.fn().mockResolvedValue(opts.staff ?? null) }],
    [ServiceMemberEntity, memberRepo],
    [DepartmentEntity, deptRepo],
  ]);
  const manager: any = { getRepository: (e: any) => repos.get(e) };
  const dataSource: any = {
    getRepository: (e: any) => repos.get(e),
    query: jest.fn().mockResolvedValue(opts.worksAt === false ? [] : [{ '?column?': 1 }]),
    transaction: jest.fn((fn) => fn(manager)),
  };
  const svc = new HospitalServicesService(deptRepo, memberRepo, dataSource);
  return { svc, deptUpdates, memberSaves, headDemotions };
}

const doctor = { id: DOC, userId: 'u-doc', specialization: 'Cardiologie', user: { firstName: 'Amine', lastName: 'B' } };

describe('HospitalServicesService', () => {
  it('only hospitals can create services', async () => {
    const { svc } = build({ facilityType: FacilityType.CLINIC });
    await expect(
      svc.createService({ clinicId: HOSP, name: 'Cardio', type: department_type.CARDIOLOGY }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('adds a doctor working at the hospital and makes them head', async () => {
    const { svc, deptUpdates, memberSaves, headDemotions } = build({ doctor });
    const view = await svc.addMember(SVC, { doctorId: DOC, role: service_member_role.HEAD });
    expect(memberSaves[0]).toMatchObject({ serviceId: SVC, userId: 'u-doc', doctorId: DOC, role: 'HEAD' });
    expect(headDemotions[0]).toEqual({ role: service_member_role.DOCTOR });
    expect(deptUpdates).toContainEqual({ id: SVC, d: { headDoctorId: DOC } });
    expect(view.name).toBe('Amine B');
  });

  it('refuses a doctor who does not work at the hospital', async () => {
    const { svc } = build({ doctor, worksAt: false });
    await expect(svc.addMember(SVC, { doctorId: DOC, role: service_member_role.DOCTOR })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses a nurse role for a doctor and a doctor role for staff', async () => {
    const { svc } = build({ doctor, staff: { id: STAFF, userId: 'u-s', user: {} } });
    await expect(svc.addMember(SVC, { doctorId: DOC, role: service_member_role.NURSE })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(svc.addMember(SVC, { staffId: STAFF, role: service_member_role.HEAD })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses the same person twice', async () => {
    const { svc } = build({ doctor, existing: { id: 'm0', isActive: true } });
    await expect(svc.addMember(SVC, { doctorId: DOC, role: service_member_role.DOCTOR })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('needs exactly one of doctor or staff', async () => {
    const { svc } = build();
    await expect(svc.addMember(SVC, { role: service_member_role.DOCTOR } as any)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
