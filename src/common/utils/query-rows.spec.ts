import { NotFoundException } from '@nestjs/common';
import { queryRows } from './query-rows';
import { BookletService } from 'src/booklet/booklet.service';

describe('queryRows', () => {
  it('unwraps the [rows, count] pair TypeORM returns for UPDATE / DELETE', () => {
    expect(queryRows([[{ id: 'a' }], 1])).toEqual([{ id: 'a' }]);
    expect(queryRows([[], 0])).toEqual([]);
  });
  it('keeps SELECT / INSERT rows as they are', () => {
    expect(queryRows([{ id: 'a' }, { id: 'b' }])).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(queryRows([])).toEqual([]);
    expect(queryRows(undefined)).toEqual([]);
  });
});

describe('BookletService.publicShare (production leak, 2026-11-29)', () => {
  // Any code used to open the FIRST patient of the table: the UPDATE matched
  // nothing, TypeORM returned [[], 0], and summary(undefined) -> findOne({ id: undefined }).
  const make = (updateResult: unknown) => {
    const patients = { findOne: jest.fn().mockResolvedValue({ id: 'first-patient-of-the-table' }) };
    const dataSource = { query: jest.fn().mockResolvedValue(updateResult) };
    const svc = Object.create(BookletService.prototype) as any;
    svc.dataSource = dataSource;
    svc.patients = patients;
    return { svc, patients };
  };

  it('an unknown or expired code is refused and never reads a patient', async () => {
    const { svc, patients } = make([[], 0]);
    await expect(svc.publicShare('fakecode123')).rejects.toBeInstanceOf(NotFoundException);
    expect(patients.findOne).not.toHaveBeenCalled();
  });

  it('summary() refuses an empty patient id instead of returning the first patient', async () => {
    const { svc, patients } = make([]);
    await expect(svc.summary(undefined)).rejects.toBeInstanceOf(NotFoundException);
    expect(patients.findOne).not.toHaveBeenCalled();
  });

  it('a valid code opens the patient it was created for', async () => {
    const { svc } = make([[{ patient_id: 'p-42', expires_at: new Date('2026-12-01T10:00:00Z') }], 1]);
    svc.summary = jest.fn().mockResolvedValue({
      patient: { firstName: 'A', lastName: 'B', dateOfBirth: '2020-01-01', gender: null, bloodType: null },
      vaccinations: { plan: [], others: [] }, growth: {}, conditions: {}, screenings: [], pregnancy: {}, medications: [],
    });
    const out = await svc.publicShare('good');
    expect(svc.summary).toHaveBeenCalledWith('p-42');
    expect(out.expiresAt).toEqual(new Date('2026-12-01T10:00:00Z'));
  });
});
